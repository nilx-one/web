// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

/// Owner-authenticated Avaia profile routes. Reading setup state is strictly
/// observational: when the Avaia does not exist, the service derives a
/// presentation-only suggestion and never inserts an identity.
pub fn avaia_router(
    repository: IdentityRepository,
    provider_links: ProviderLinkRepository,
    telegram_verifier: TelegramInitDataVerifier,
    discord_oauth: Option<DiscordOAuthClient>,
    native_auth: NativeAuthConfig,
    product: Option<crate::product_bond_auth::ProductBondAuth>,
) -> Router {
    avaia_router_with_product(
        repository,
        provider_links,
        telegram_verifier,
        discord_oauth,
        native_auth,
        Arc::new(SystemClock),
        product,
    )
}

#[cfg(test)]
fn avaia_router_with_clock(
    repository: IdentityRepository,
    provider_links: ProviderLinkRepository,
    telegram_verifier: TelegramInitDataVerifier,
    discord_oauth: Option<DiscordOAuthClient>,
    native_auth: NativeAuthConfig,
    clock: Arc<dyn Clock>,
) -> Router {
    avaia_router_with_product(
        repository,
        provider_links,
        telegram_verifier,
        discord_oauth,
        native_auth,
        clock,
        None,
    )
}

fn avaia_router_with_product(
    repository: IdentityRepository,
    provider_links: ProviderLinkRepository,
    telegram_verifier: TelegramInitDataVerifier,
    discord_oauth: Option<DiscordOAuthClient>,
    native_auth: NativeAuthConfig,
    clock: Arc<dyn Clock>,
    product: Option<crate::product_bond_auth::ProductBondAuth>,
) -> Router {
    let password_engine = native_auth.password_engine();
    let dummy_password_hash = password_engine
        .hash("0x1 constant-shape dummy password")
        .expect("native password hashing must initialize");
    let state = ApiState {
        repository,
        telegram_verifier,
        discord_oauth,
        clock,
        password_engine,
        secret_digester: native_auth.secret_digester(),
        remembered_bond_signer: native_auth.remembered_bond_signer(),
        native_auth,
        limiter: AttemptLimiter::default(),
        provider_links,
        dummy_password_hash,
        product,
    };

    Router::new()
        .route(
            "/api/v1/identity/avaia",
            get(read_owned_avaia).post(create_or_update_owned_avaia),
        )
        .route(
            "/api/v1/identity/avaia/location",
            post(write_owned_avaia_location),
        )
        .route("/api/v1/identity/avaia/travel", post(bring_owned_avaia))
        .route("/api/v1/identity/avaia/avatar", post(choose_owned_avaia_avatar_model))
        .layer(DefaultBodyLimit::max(MAX_REQUEST_BYTES))
        .with_state(state)
}

async fn read_owned_avaia(State(state): State<ApiState>, headers: HeaderMap) -> Response {
    let now = match now(&state) {
        Ok(value) => value,
        Err(_) => return unavailable(),
    };
    let (identity, _active, _token_hash, cookie) =
        match authenticated_bond(&state, &headers, now).await {
            Ok(value) => value,
            Err(error) => return error.into_response(),
        };
    let Ok(owner) = PubDress::from_str(&identity.pub_dress) else {
        tracing::error!("stored human pub_dress is invalid");
        return unavailable();
    };

    let profile = match state.repository.owned_avaia_identity(&owner).await {
        Ok(Some(profile)) => profile,
        Ok(None) => crate::AvaiaIdentityRecord {
            pub_dress: AvaiaPubDress::derive_default(&owner).to_string(),
            owner_pub_dress: owner.to_string(),
            configuration_state: crate::AvaiaConfigurationState::Unconfigured,
        },
        Err(error) => {
            tracing::error!(%error, "owned Avaia profile lookup failed");
            return unavailable();
        }
    };
    let location = match state.repository.read_avaia_location(&owner).await {
        Ok(value) => value,
        Err(error) => {
            tracing::error!(%error, "owned Avaia location lookup failed");
            return unavailable();
        }
    };
    let can_travel = match state.repository.role_for(owner.as_str()).await {
        Ok(role) => role == crate::BondAccessRole::Admin,
        Err(error) => {
            tracing::error!(%error, "Avaia travel role lookup failed");
            return unavailable();
        }
    };
    let avatar_model = match owned_avaia_avatar_model(&state, &owner).await {
        Ok(value) => value,
        Err(()) => return unavailable(),
    };
    let mut projection = avaia_identity_projection(profile, location, avatar_model);
    projection.can_travel = Some(can_travel);
    let mut response = no_store_json(StatusCode::OK, projection);
    if let Some(cookie) = cookie {
        append_cookie(&mut response, cookie);
    }
    response
}

async fn create_or_update_owned_avaia(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Json(request): Json<AvaiaProfileUpdateRequest>,
) -> Response {
    if let Some(response) = reject_missing_csrf(&headers) {
        return response;
    }
    let now = match now(&state) {
        Ok(value) => value,
        Err(_) => return unavailable(),
    };
    let (identity, active, _token_hash, cookie) =
        match authenticated_bond(&state, &headers, now).await {
            Ok(value) => value,
            Err(error) => return error.into_response(),
        };
    if !active {
        return with_session_cookie(session_inactive(), cookie);
    }
    let mut response = create_or_update_owned_avaia_response(&state, identity, &request, now).await;
    if let Some(cookie) = cookie {
        append_cookie(&mut response, cookie);
    }
    response
}

async fn create_or_update_owned_avaia_response(
    state: &ApiState,
    identity: IdentityRecord,
    request: &AvaiaProfileUpdateRequest,
    now: u64,
) -> Response {
    let Ok(owner) = PubDress::from_str(&identity.pub_dress) else {
        tracing::error!("stored human pub_dress is invalid");
        return unavailable();
    };
    if let Err(retry_after) = state
        .limiter
        .consume(format!("avaia-profile:{}", owner.as_str()), now, 8, 3600)
        .and_then(|_| state.limiter.consume("avaia-profile:global", now, 500, 3600))
    {
        return rate_limited(retry_after);
    }

    let next = match AvaiaPubDress::from_str(&request.pub_dress) {
        Ok(value) => value,
        Err(error) => return invalid_avaia_pub_dress(error),
    };
    if next.owner_discriminator() != owner.discriminator() {
        return no_store_error(
            StatusCode::UNPROCESSABLE_ENTITY,
            "avaia_owner_discriminator_mismatch",
            "The Avaia address must keep its owner's discriminator.",
        );
    }

    match state.repository.configure_owned_avaia(&owner, &next, now).await {
        Ok(crate::AvaiaUpdateOutcome::Updated(profile)) => {
            let location = match state.repository.read_avaia_location(&owner).await {
                Ok(value) => value,
                Err(error) => {
                    tracing::error!(%error, "owned Avaia location lookup failed");
                    return unavailable();
                }
            };
            let avatar_model = match owned_avaia_avatar_model(state, &owner).await {
                Ok(value) => value,
                Err(()) => return unavailable(),
            };
            no_store_json(
                StatusCode::OK,
                avaia_identity_projection(profile, location, avatar_model),
            )
        }
        Ok(crate::AvaiaUpdateOutcome::AvaiaUnavailable) => no_store_error(
            StatusCode::CONFLICT,
            "avaia_unavailable",
            "That Avaia address belongs to another identity.",
        ),
        Ok(crate::AvaiaUpdateOutcome::OwnerDiscriminatorMismatch) => no_store_error(
            StatusCode::UNPROCESSABLE_ENTITY,
            "avaia_owner_discriminator_mismatch",
            "The Avaia address must keep its owner's discriminator.",
        ),
        Ok(crate::AvaiaUpdateOutcome::Unknown) => unauthorized(),
        Err(error) => {
            tracing::error!(%error, "owned Avaia profile update failed");
            unavailable()
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct AvaiaProfileUpdateRequest {
    pub_dress: String,
}

#[derive(Debug, Serialize)]
struct AvaiaIdentityProjection {
    pub_dress: String,
    owner_pub_dress: String,
    configuration_state: &'static str,
    model_ref: Option<String>,
    /// The chassis the owner chose for this Avaia. Absent while none was
    /// chosen: clients then draw the bare chassis.
    #[serde(skip_serializing_if = "Option::is_none")]
    avatar_model: Option<String>,
    /// How much larger than its published chassis this Avaia stands. Clients
    /// scale uniformly and never show it as a height.
    #[serde(skip_serializing_if = "Option::is_none")]
    avatar_scale: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    can_travel: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    location: Option<AvaiaLocationProjection>,
}

#[derive(Debug, Serialize)]
struct AvaiaLocationProjection {
    coordinate: GeoCoordinate,
    travel_revision: String,
}

fn avaia_identity_projection(
    profile: crate::AvaiaIdentityRecord,
    location: Option<crate::AvaiaLocation>,
    avatar: AvaiaAvatar,
) -> AvaiaIdentityProjection {
    AvaiaIdentityProjection {
        pub_dress: profile.pub_dress,
        owner_pub_dress: profile.owner_pub_dress,
        configuration_state: profile.configuration_state.as_str(),
        model_ref: None,
        avatar_model: avatar.model,
        avatar_scale: avatar.scale,
        can_travel: None,
        location: location.map(|location| AvaiaLocationProjection {
            coordinate: location.coordinate,
            travel_revision: location.travel_revision.to_string(),
        }),
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct AvaiaLocationUpdateRequest {
    longitude: f64,
    latitude: f64,
}

async fn write_owned_avaia_location(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Json(request): Json<AvaiaLocationUpdateRequest>,
) -> Response {
    if let Some(response) = reject_missing_csrf(&headers) {
        return response;
    }
    let now = match now(&state) {
        Ok(value) => value,
        Err(_) => return unavailable(),
    };
    let (identity, active, _token_hash, cookie) =
        match authenticated_bond(&state, &headers, now).await {
            Ok(value) => value,
            Err(error) => return error.into_response(),
        };
    if !active {
        return with_session_cookie(session_inactive(), cookie);
    }
    let mut response = write_owned_avaia_location_response(&state, identity, &request, now).await;
    if let Some(cookie) = cookie {
        append_cookie(&mut response, cookie);
    }
    response
}

async fn write_owned_avaia_location_response(
    state: &ApiState,
    identity: IdentityRecord,
    request: &AvaiaLocationUpdateRequest,
    now: u64,
) -> Response {
    let Ok(owner) = PubDress::from_str(&identity.pub_dress) else {
        tracing::error!("stored human pub_dress is invalid");
        return unavailable();
    };
    if let Err(retry_after) = state
        .limiter
        .consume(format!("avaia-location:{}", owner.as_str()), now, 120, 3600)
        .and_then(|_| state.limiter.consume("avaia-location:global", now, 5_000, 3600))
    {
        return rate_limited(retry_after);
    }

    let coordinate = match GeoCoordinate::from_degrees(request.longitude, request.latitude) {
        Ok(value) => value,
        Err(_) => {
            return no_store_error(
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid_avaia_location",
                "Longitude and latitude must be finite WGS84 degrees.",
            );
        }
    };

    // Location publication is not an Avaia creation boundary.
    let exists = match state.repository.owned_avaia_identity(&owner).await {
        Ok(Some(_)) => true,
        Ok(None) => false,
        Err(error) => {
            tracing::error!(%error, "owned Avaia profile lookup failed");
            return unavailable();
        }
    };
    if !exists {
        return no_store_error(
            StatusCode::CONFLICT,
            "avaia_unavailable",
            "Create the Avaia before publishing its location.",
        );
    }

    let location = crate::AvaiaLocation::new(coordinate, crate::DecimalU64::new(now));
    if let Err(error) = state.repository.write_avaia_location(&owner, location).await {
        tracing::error!(%error, "owned Avaia location write failed");
        return unavailable();
    }

    let avatar_model = match owned_avaia_avatar_model(state, &owner).await {
        Ok(value) => value,
        Err(()) => return unavailable(),
    };
    match state.repository.owned_avaia_identity(&owner).await {
        Ok(Some(profile)) => no_store_json(
            StatusCode::OK,
            avaia_identity_projection(profile, Some(location), avatar_model),
        ),
        Ok(None) => no_store_error(
            StatusCode::CONFLICT,
            "avaia_unavailable",
            "Create the Avaia before publishing its location.",
        ),
        Err(error) => {
            tracing::error!(%error, "owned Avaia profile lookup failed");
            unavailable()
        }
    }
}

/// A confirmed device observation brings Avaia to Bond, without declaring
/// a manual Bond position. The service never infers confirmation from GPS:
/// only an explicit authenticated POST can cause this transition.
async fn bring_owned_avaia(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Json(request): Json<AvaiaLocationUpdateRequest>,
) -> Response {
    if let Some(response) = reject_missing_csrf(&headers) {
        return response;
    }
    let now = match now(&state) {
        Ok(value) => value,
        Err(_) => return unavailable(),
    };
    let (identity, active, _token_hash, cookie) =
        match authenticated_bond(&state, &headers, now).await {
            Ok(value) => value,
            Err(error) => return error.into_response(),
        };
    if !active {
        return with_session_cookie(session_inactive(), cookie);
    }
    let mut response = bring_owned_avaia_response(&state, identity, &request, now).await;
    if let Some(cookie) = cookie {
        append_cookie(&mut response, cookie);
    }
    response
}

async fn bring_owned_avaia_response(
    state: &ApiState,
    identity: IdentityRecord,
    request: &AvaiaLocationUpdateRequest,
    now: u64,
) -> Response {
    let Ok(owner) = PubDress::from_str(&identity.pub_dress) else {
        return unavailable();
    };
    if let Err(retry_after) = state
        .limiter
        .consume(format!("avaia-travel:{}", owner.as_str()), now, 12, 3600)
        .and_then(|_| state.limiter.consume("avaia-travel:global", now, 500, 3600))
    {
        return rate_limited(retry_after);
    }
    let coordinate = match GeoCoordinate::from_degrees(request.longitude, request.latitude) {
        Ok(value) => value,
        Err(_) => {
            return no_store_error(
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid_avaia_location",
                "Longitude and latitude must be finite WGS84 degrees.",
            );
        }
    };
    match state.repository.bring_avaia_to_bond(&owner, coordinate, crate::DecimalU64::new(now)).await {
        Ok(crate::AvaiaTravelOutcome::Arrived) => {
            let profile = match state.repository.owned_avaia_identity(&owner).await {
                Ok(Some(value)) => value,
                _ => return unavailable(),
            };
            let location = match state.repository.read_avaia_location(&owner).await {
                Ok(value) => value,
                Err(error) => {
                    tracing::error!(%error, "Avaia arrival read failed");
                    return unavailable();
                }
            };
            let avatar_model = match owned_avaia_avatar_model(state, &owner).await {
                Ok(value) => value,
                Err(()) => return unavailable(),
            };
            let mut projection = avaia_identity_projection(profile, location, avatar_model);
            projection.can_travel = Some(true);
            no_store_json(StatusCode::OK, projection)
        }
        Ok(crate::AvaiaTravelOutcome::AdminRequired) => no_store_error(
            StatusCode::FORBIDDEN,
            "admin_required",
            "Only an administrator can travel with Avaia.",
        ),
        Ok(crate::AvaiaTravelOutcome::AvaiaUnavailable) => no_store_error(
            StatusCode::CONFLICT,
            "avaia_unavailable",
            "Create Avaia before travelling together.",
        ),
        Err(error) => {
            tracing::error!(%error, "Avaia travel failed");
            unavailable()
        }
    }
}

/// The chassis the owned Avaia wears, as stored; `None` while none was chosen.
/// A failed read is logged here; the caller answers it as unavailable.
async fn owned_avaia_avatar_model(state: &ApiState, owner: &PubDress) -> Result<AvaiaAvatar, ()> {
    let read = async {
        Ok::<_, crate::RepositoryError>(AvaiaAvatar {
            model: state.repository.avaia_avatar_model(owner.as_str()).await?,
            scale: state.repository.avaia_avatar_scale(owner.as_str()).await?,
        })
    };
    read.await.map_err(|error| {
        tracing::error!(%error, "owned Avaia avatar model lookup failed");
    })
}

/// The chassis an Avaia wears and the scale Core gives its body: every Avaia
/// has one, whatever it wears.
struct AvaiaAvatar {
    model: Option<String>,
    scale: Option<f64>,
}

/// The Avaia chassis. An Avaia is never drawn from a human study, and a Bond
/// never from the chassis: Core's schema refuses either crossing as well.
const AVAIA_AVATAR_MODELS: [&str; 2] = ["avaia", "avaia-cleaner"];

async fn choose_owned_avaia_avatar_model(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Json(request): Json<AvatarModelRequest>,
) -> Response {
    if let Some(response) = reject_missing_csrf(&headers) {
        return response;
    }
    let now = match now(&state) {
        Ok(value) => value,
        Err(_) => return unavailable(),
    };
    let (identity, active, _token_hash, cookie) =
        match authenticated_bond(&state, &headers, now).await {
            Ok(value) => value,
            Err(error) => return error.into_response(),
        };
    if !active {
        return with_session_cookie(session_inactive(), cookie);
    }
    let mut response =
        choose_owned_avaia_avatar_model_response(&state, identity, request, now).await;
    if let Some(cookie) = cookie {
        append_cookie(&mut response, cookie);
    }
    response
}

async fn choose_owned_avaia_avatar_model_response(
    state: &ApiState,
    identity: IdentityRecord,
    request: AvatarModelRequest,
    now: u64,
) -> Response {
    let Ok(owner) = PubDress::from_str(&identity.pub_dress) else {
        tracing::error!("stored human pub_dress is invalid");
        return unavailable();
    };
    if let Err(retry_after) = state
        .limiter
        .consume(format!("avaia-avatar-model:{}", owner.as_str()), now, 30, 3600)
        .and_then(|_| state.limiter.consume("avaia-avatar-model:global", now, 2_000, 3600))
    {
        return rate_limited(retry_after);
    }
    if !AVAIA_AVATAR_MODELS.contains(&request.model.as_str()) {
        return no_store_error(
            StatusCode::UNPROCESSABLE_ENTITY,
            "unknown_avatar_model",
            "That Avaia chassis is not published.",
        );
    }
    match state
        .repository
        .set_avaia_avatar_model(owner.as_str(), &request.model)
        .await
    {
        Ok(true) => {}
        Ok(false) => {
            return no_store_error(
                StatusCode::CONFLICT,
                "avaia_unavailable",
                "Create the Avaia before choosing its chassis.",
            );
        }
        Err(error) => {
            tracing::error!(%error, "owned Avaia avatar model update failed");
            return unavailable();
        }
    }
    let profile = match state.repository.owned_avaia_identity(&owner).await {
        Ok(Some(value)) => value,
        Ok(None) => {
            return no_store_error(
                StatusCode::CONFLICT,
                "avaia_unavailable",
                "Create the Avaia before choosing its chassis.",
            );
        }
        Err(error) => {
            tracing::error!(%error, "owned Avaia profile lookup failed");
            return unavailable();
        }
    };
    let location = match state.repository.read_avaia_location(&owner).await {
        Ok(value) => value,
        Err(error) => {
            tracing::error!(%error, "owned Avaia location lookup failed");
            return unavailable();
        }
    };
    let avatar = match owned_avaia_avatar_model(state, &owner).await {
        Ok(value) => value,
        Err(()) => return unavailable(),
    };
    no_store_json(StatusCode::OK, avaia_identity_projection(profile, location, avatar))
}

#[cfg(test)]
mod avaia_lifecycle_api_tests {
    use std::sync::{atomic::{AtomicU64, Ordering}, Arc};

    use axum::{
        body::{Body, to_bytes},
        http::{
            Request, StatusCode,
            header::{AUTHORIZATION, COOKIE, SET_COOKIE},
        },
    };
    use hmac::{Hmac, Mac};
    use serde_json::Value;
    use sha2::Sha256;
    use tower::ServiceExt as _;
    use url::form_urlencoded;

    use super::{Clock, avaia_router_with_clock};
    use crate::{BondAccessRole, IdentityRepository, NativeAuthConfig, ProviderIdentity, PubDress, TelegramInitDataVerifier};

    const TOKEN: &str = "123456:development-token";
    const NOW: u64 = 1_800_000_000;
    static TEST_DATABASE_ID: AtomicU64 = AtomicU64::new(0);

    fn test_database_url() -> String {
        let id = TEST_DATABASE_ID.fetch_add(1, Ordering::Relaxed);
        format!("sqlite:file:avaia-api-lifecycle-{id}?mode=memory&cache=shared")
    }

    #[derive(Debug)]
    struct StaticClock;

    impl Clock for StaticClock {
        fn now_unix_seconds(&self) -> Result<u64, super::ClockError> {
            Ok(NOW)
        }
    }

    fn signed_init_data(user_id: i64) -> String {
        let mut fields = std::collections::BTreeMap::from([
            ("auth_date", NOW.to_string()),
            ("query_id", "avaia-lifecycle-query".to_owned()),
            ("user", format!(r#"{{"id":{user_id},"first_name":"Sasha"}}"#)),
        ]);
        let check = fields
            .iter()
            .map(|(key, value)| format!("{key}={value}"))
            .collect::<Vec<_>>()
            .join("\n");
        let mut secret = Hmac::<Sha256>::new_from_slice(b"WebAppData").expect("valid key");
        secret.update(TOKEN.as_bytes());
        let secret = secret.finalize().into_bytes();
        let mut signature = Hmac::<Sha256>::new_from_slice(&secret).expect("valid key");
        signature.update(check.as_bytes());
        let hash = signature
            .finalize()
            .into_bytes()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>();
        fields.insert("hash", hash);
        form_urlencoded::Serializer::new(String::new())
            .extend_pairs(fields)
            .finish()
    }

    async fn app(user_id: i64, owner: &str) -> (axum::Router, String) {
        app_with_role(user_id, owner, false).await
    }

    async fn app_with_role(user_id: i64, owner: &str, is_admin: bool) -> (axum::Router, String) {
        let database_url = test_database_url();
        let repository = IdentityRepository::connect(&database_url).await.expect("repository");
        let owner: PubDress = owner.parse().expect("owner");
        repository
            .register(&owner, &ProviderIdentity::telegram(user_id), NOW)
            .await
            .expect("registration");
        if is_admin {
            repository
                .set_role(&owner, BondAccessRole::Admin)
                .await
                .expect("assign admin role");
        }
        let provider_links = crate::ProviderLinkRepository::connect(&database_url)
            .await
            .expect("provider links");
        let app = avaia_router_with_clock(
            repository,
            provider_links,
            TelegramInitDataVerifier::new(TOKEN.to_owned(), 300),
            None,
            NativeAuthConfig::new(
                "test-auth-secret-that-is-at-least-thirty-two-bytes",
                "test-password-pepper-that-is-at-least-thirty-two-bytes",
            )
            .expect("native auth configuration"),
            Arc::new(StaticClock),
        );
        (app, signed_init_data(user_id))
    }

    async fn json(response: axum::response::Response) -> Value {
        let body = to_bytes(response.into_body(), 8192).await.expect("body");
        serde_json::from_slice(&body).expect("json")
    }

    #[tokio::test]
    async fn travel_rejects_non_admin_and_admin_without_owned_avaia() {
        let (user_app, user_auth) = app(8991, "0x1sky").await;
        let request = || {
            Request::post("/api/v1/identity/avaia/travel")
                .header(AUTHORIZATION, format!("tma {user_auth}"))
                .header("x-0x1-csrf", "1")
                .header("content-type", "application/json")
                .body(Body::from(r#"{"longitude":30.5234,"latitude":50.4501}"#))
                .expect("request")
        };
        let denied = user_app.oneshot(request()).await.expect("denied");
        assert_eq!(denied.status(), StatusCode::FORBIDDEN);
        assert_eq!(json(denied).await["error"]["code"], "admin_required");

        let (admin_app, admin_auth) = app_with_role(8992, "0x1sky", true).await;
        let missing = admin_app
            .oneshot(
                Request::post("/api/v1/identity/avaia/travel")
                    .header(AUTHORIZATION, format!("tma {admin_auth}"))
                    .header("x-0x1-csrf", "1")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"longitude":30.5234,"latitude":50.4501}"#))
                    .expect("request"),
            )
            .await
            .expect("missing Avaia");
        assert_eq!(missing.status(), StatusCode::CONFLICT);
        assert_eq!(json(missing).await["error"]["code"], "avaia_unavailable");
    }

    #[tokio::test]
    async fn read_is_observational_and_returns_derived_suggestion() {
        let (app, auth) = app(8901, "0x1sky").await;
        let response = app
            .oneshot(
                Request::get("/api/v1/identity/avaia")
                    .header(AUTHORIZATION, format!("tma {auth}"))
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = json(response).await;
        assert_eq!(body["pub_dress"], "x1skai");
        assert_eq!(body["owner_pub_dress"], "0x1sky");
        assert_eq!(body["configuration_state"], "unconfigured");
    }

    #[tokio::test]
    async fn location_requires_existing_avaia() {
        let (app, auth) = app(8902, "0x1sky").await;
        let response = app
            .oneshot(
                Request::post("/api/v1/identity/avaia/location")
                    .header(AUTHORIZATION, format!("tma {auth}"))
                    .header("x-0x1-csrf", "1")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"longitude":30.5234,"latitude":50.4501}"#))
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::CONFLICT);
        assert_eq!(json(response).await["error"]["code"], "avaia_unavailable");
    }

    #[tokio::test]
    async fn explicit_create_is_idempotent() {
        let (app, auth) = app(8903, "0x1sky").await;
        let create = |credential: (axum::http::HeaderName, String)| {
            Request::post("/api/v1/identity/avaia")
                .header(credential.0, credential.1)
                .header("x-0x1-csrf", "1")
                .header("content-type", "application/json")
                .body(Body::from(r#"{"pub_dress":"x1newai"}"#))
                .expect("request")
        };
        let first = app
            .clone()
            .oneshot(create((AUTHORIZATION, format!("tma {auth}"))))
            .await
            .expect("response");
        assert_eq!(first.status(), StatusCode::OK);
        // The replay continues the same client's session rather than
        // presenting the provider proof again as a second device would
        // (Single Active Client).
        let cookie = first
            .headers()
            .get(SET_COOKIE)
            .expect("a session cookie is set on first authentication")
            .to_str()
            .expect("cookie header is valid UTF-8")
            .split(';')
            .next()
            .expect("cookie has a name=value pair")
            .to_owned();
        assert_eq!(json(first).await["configuration_state"], "configured");

        let replay = app
            .oneshot(create((COOKIE, cookie)))
            .await
            .expect("response");
        assert_eq!(replay.status(), StatusCode::OK);
        let body = json(replay).await;
        assert_eq!(body["pub_dress"], "x1newai");
        assert_eq!(body["configuration_state"], "configured");
    }

    #[tokio::test]
    async fn the_owner_chooses_its_avaias_chassis_and_reads_it_back() {
        let (app, auth) = app(8904, "0x1sky").await;
        let choose = |credential: (axum::http::HeaderName, String), model: &str| {
            Request::post("/api/v1/identity/avaia/avatar")
                .header(credential.0, credential.1)
                .header("x-0x1-csrf", "1")
                .header("content-type", "application/json")
                .body(Body::from(format!(r#"{{"model":"{model}"}}"#)))
                .expect("request")
        };

        // Nothing to dress before the Avaia exists.
        let missing = app
            .clone()
            .oneshot(choose((AUTHORIZATION, format!("tma {auth}")), "avaia-cleaner"))
            .await
            .expect("response");
        assert_eq!(missing.status(), StatusCode::CONFLICT);
        let cookie = missing
            .headers()
            .get(SET_COOKIE)
            .expect("a session cookie is set on first authentication")
            .to_str()
            .expect("cookie header is valid UTF-8")
            .split(';')
            .next()
            .expect("cookie has a name=value pair")
            .to_owned();
        assert_eq!(json(missing).await["error"]["code"], "avaia_unavailable");

        let created = app
            .clone()
            .oneshot(
                Request::post("/api/v1/identity/avaia")
                    .header(COOKIE, cookie.clone())
                    .header("x-0x1-csrf", "1")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"pub_dress":"x1skai"}"#))
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(created.status(), StatusCode::OK);
        assert!(json(created).await.get("avatar_model").is_none());

        // A human study is not the Avaia's to wear.
        let human = app
            .clone()
            .oneshot(choose((COOKIE, cookie.clone()), "adam-study"))
            .await
            .expect("response");
        assert_eq!(human.status(), StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(json(human).await["error"]["code"], "unknown_avatar_model");

        let chosen = app
            .clone()
            .oneshot(choose((COOKIE, cookie.clone()), "avaia-cleaner"))
            .await
            .expect("response");
        assert_eq!(chosen.status(), StatusCode::OK);
        let body = json(chosen).await;
        assert_eq!(body["pub_dress"], "x1skai");
        assert_eq!(body["avatar_model"], "avaia-cleaner");

        let read = app
            .oneshot(
                Request::get("/api/v1/identity/avaia")
                    .header(COOKIE, cookie)
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(read.status(), StatusCode::OK);
        assert_eq!(json(read).await["avatar_model"], "avaia-cleaner");
    }
}

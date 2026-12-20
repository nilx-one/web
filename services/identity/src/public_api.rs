// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

use std::str::FromStr;

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Query, State},
    http::{
        HeaderMap, HeaderValue, StatusCode,
        header::{CACHE_CONTROL, HOST, RETRY_AFTER},
    },
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::{Deserialize, Serialize};

use crate::{
    GeoCoordinate, IdentityRepository, PubDress, PubDressLabel, rate_limit::AttemptLimiter,
};

const MAX_REQUEST_BYTES: usize = 2 * 1024;
const PUBLIC_ZONE: &str = "nilx.one";

#[derive(Clone)]
struct PublicApiState {
    repository: IdentityRepository,
    limiter: AttemptLimiter,
}

pub fn router(repository: IdentityRepository) -> Router {
    Router::new()
        .route(
            "/api/v1/identity/url/resolve",
            post(resolve_pub_dress_label),
        )
        .route("/api/v1/identity/public", get(read_public_identity))
        .route("/api/v1/identity/business", get(read_business_surface))
        .route("/api/v1/identity/stations", get(read_business_stations))
        .layer(DefaultBodyLimit::max(MAX_REQUEST_BYTES))
        .with_state(PublicApiState {
            repository,
            limiter: AttemptLimiter::default(),
        })
}

async fn resolve_pub_dress_label(
    State(state): State<PublicApiState>,
    headers: HeaderMap,
    Json(request): Json<ResolvePubDressLabelRequest>,
) -> Response {
    let now = unix_seconds();
    let source = request_source(&headers);
    if let Err(retry_after) = state
        .limiter
        .consume(format!("pub-url-resolve:source:{source}"), now, 60, 60)
        .and_then(|_| {
            state
                .limiter
                .consume("pub-url-resolve:global", now, 2_000, 60)
        })
    {
        return rate_limited(retry_after);
    }

    let label = match PubDressLabel::from_str(&request.label) {
        Ok(value) => value,
        Err(_) => {
            return no_store_error(
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid_pub_dress_label",
                "Use the canonical DNS label returned by 0x1 Core.",
            );
        }
    };

    match state.repository.is_pub_dress_label_available(&label).await {
        Ok(available) => no_store_json(
            StatusCode::OK,
            PubDressLabelResolutionResponse {
                label: label.to_string(),
                state: if available {
                    PubDressLabelResolutionKind::Available
                } else {
                    PubDressLabelResolutionKind::Registered
                },
            },
        ),
        Err(error) => {
            tracing::error!(%error, "public Bond label resolution failed");
            unavailable()
        }
    }
}

async fn read_public_identity(State(state): State<PublicApiState>, headers: HeaderMap) -> Response {
    let Some(label) = public_label_from_host(&headers) else {
        return not_found();
    };

    match state.repository.find_by_pub_dress_label(&label).await {
        Ok(Some(record)) => {
            let owner: PubDress = match record.identity.pub_dress.parse() {
                Ok(value) => value,
                Err(_) => {
                    tracing::error!("public Bond pub_dress is invalid");
                    return unavailable();
                }
            };
            let experience = match state.repository.read_pub_info(&owner).await {
                Ok(value) => value,
                Err(error) => {
                    tracing::error!(%error, "public pub_info lookup failed");
                    return unavailable();
                }
            };
            let avaia = match &record.identity.avaia_pub_dress {
                Some(avaia_pub_dress) => {
                    let location = match state.repository.read_avaia_location(&owner).await {
                        Ok(value) => value,
                        Err(error) => {
                            tracing::error!(%error, "public Avaia location lookup failed");
                            return unavailable();
                        }
                    };
                    let configuration_state =
                        match state.repository.owned_avaia_identity(&owner).await {
                            Ok(Some(profile)) => profile.configuration_state.as_str(),
                            Ok(None) => "unconfigured",
                            Err(error) => {
                                tracing::error!(%error, "public Avaia configuration lookup failed");
                                return unavailable();
                            }
                        };
                    let avatar_model =
                        match state.repository.avaia_avatar_model(owner.as_str()).await {
                            Ok(value) => value.unwrap_or_else(|| "avaia".to_owned()),
                            Err(error) => {
                                tracing::error!(%error, "public Avaia chassis lookup failed");
                                return unavailable();
                            }
                        };
                    let avatar_scale =
                        match state.repository.avaia_avatar_scale(owner.as_str()).await {
                            Ok(value) => value,
                            Err(error) => {
                                tracing::error!(%error, "public Avaia scale lookup failed");
                                return unavailable();
                            }
                        };
                    Some(PublicAvaiaProjection {
                        pub_dress: avaia_pub_dress.clone(),
                        avatar_model,
                        avatar_scale,
                        configuration_state,
                        location: location.map(|location| PublicAvaiaLocation {
                            coordinate: location.coordinate,
                        }),
                    })
                }
                None => None,
            };
            let bond_type = match state.repository.role_for(owner.as_str()).await {
                Ok(crate::BondAccessRole::Business) => "business",
                Ok(_) => "person",
                Err(error) => {
                    tracing::error!(%error, "public Bond classification lookup failed");
                    return unavailable();
                }
            };
            let stations = match state.repository.business_stations_of(&owner).await {
                Ok(value) => value.into_iter().map(PublicStation::from).collect(),
                Err(error) => {
                    tracing::error!(%error, "public business stations lookup failed");
                    return unavailable();
                }
            };
            no_store_json(
                StatusCode::OK,
                PublicIdentityProjection {
                    bond_type,
                    pub_dress_url: record.readable_url(PUBLIC_ZONE),
                    pub_dress: record.identity.pub_dress,
                    avaia,
                    stations,
                    pub_info: PublicPubInfo {
                        experience: PublicExperience {
                            authority: crate::repository::EXPERIENCE_AUTHORITY,
                            bond_xp: experience.bond_xp,
                            avaia_xp: experience.avaia_xp,
                        },
                    },
                },
            )
        }
        Ok(None) => not_found(),
        Err(error) => {
            tracing::error!(%error, "public Bond lookup failed");
            unavailable()
        }
    }
}

/// A public view of a registered Business Bond, independent of the visitor's session.
/// The canonical point publisher is not the legacy station-Avaia table. Until
/// that publisher is wired, its absence is explicit rather than an empty listing.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BusinessSurfaceQuery {
    label: String,
}

async fn read_business_surface(
    State(state): State<PublicApiState>,
    Query(query): Query<BusinessSurfaceQuery>,
) -> Response {
    let label = match PubDressLabel::from_str(&query.label) {
        Ok(label) => label,
        Err(_) => return not_found(),
    };
    let record = match state.repository.find_by_pub_dress_label(&label).await {
        Ok(Some(record)) => record,
        Ok(None) => return not_found(),
        Err(error) => {
            tracing::error!(%error, "business public label lookup failed");
            return unavailable();
        }
    };
    match state.repository.role_for(&record.identity.pub_dress).await {
        Ok(crate::BondAccessRole::Business) => {}
        Ok(_) => return not_found(),
        Err(error) => {
            tracing::error!(%error, "business classification lookup failed");
            return unavailable();
        }
    }
    no_store_json(
        StatusCode::OK,
        serde_json::json!({
            "schemaVersion": 1,
            "pubDress": record.identity.pub_dress,
            "publicUrl": record.readable_url(PUBLIC_ZONE),
            "displayName": record.identity.pub_dress,
            "contacts": [],
            "directory": { "kind": "unavailable" }
        }),
    )
}

/// Every stationed Avaia, for every Bond's map. A station stands at its shop
/// and never walks, so this is the whole answer, not a viewport query.
async fn read_business_stations(State(state): State<PublicApiState>) -> Response {
    match state.repository.business_stations().await {
        Ok(stations) => no_store_json(
            StatusCode::OK,
            PublicStations {
                stations: stations.into_iter().map(PublicStation::from).collect(),
            },
        ),
        Err(error) => {
            tracing::error!(%error, "business station lookup failed");
            unavailable()
        }
    }
}

fn public_label_from_host(headers: &HeaderMap) -> Option<PubDressLabel> {
    let host = headers.get(HOST)?.to_str().ok()?.trim_end_matches('.');
    let host = host.split_once(':').map_or(host, |(name, _)| name);
    let host = host.to_ascii_lowercase();
    let suffix = format!(".{PUBLIC_ZONE}");
    let label = host.strip_suffix(&suffix)?;
    if label.is_empty() || label.contains('.') {
        return None;
    }
    PubDressLabel::from_str(label).ok()
}

fn unix_seconds() -> u64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |duration| duration.as_secs())
}

fn request_source(headers: &HeaderMap) -> String {
    headers
        .get("x-forwarded-for")
        .or_else(|| headers.get("x-real-ip"))
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(',').next())
        .map(str::trim)
        .filter(|value| {
            !value.is_empty()
                && value.len() <= 64
                && value
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b':' | b'-'))
        })
        .unwrap_or("unknown")
        .to_owned()
}

fn no_store_json<T: Serialize>(status: StatusCode, body: T) -> Response {
    let mut response = (status, Json(body)).into_response();
    response
        .headers_mut()
        .insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn no_store_error(status: StatusCode, code: &'static str, message: &'static str) -> Response {
    no_store_json(
        status,
        ErrorEnvelope {
            error: ApiError { code, message },
        },
    )
}

fn rate_limited(retry_after: u64) -> Response {
    let mut response = no_store_error(
        StatusCode::TOO_MANY_REQUESTS,
        "rate_limited",
        "Too many identity requests. Wait before trying again.",
    );
    if let Ok(value) = HeaderValue::from_str(&retry_after.max(1).to_string()) {
        response.headers_mut().insert(RETRY_AFTER, value);
    }
    response
}

fn not_found() -> Response {
    no_store_error(
        StatusCode::NOT_FOUND,
        "public_bond_not_found",
        "No public Bond is allocated to this address.",
    )
}

fn unavailable() -> Response {
    no_store_error(
        StatusCode::SERVICE_UNAVAILABLE,
        "identity_service_unavailable",
        "Identity lookup is temporarily unavailable.",
    )
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ResolvePubDressLabelRequest {
    label: String,
}

#[derive(Debug, Serialize)]
struct PubDressLabelResolutionResponse {
    label: String,
    state: PubDressLabelResolutionKind,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
enum PubDressLabelResolutionKind {
    Available,
    Registered,
}

#[derive(Debug, Serialize)]
struct PublicIdentityProjection {
    bond_type: &'static str,
    pub_dress: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    avaia: Option<PublicAvaiaProjection>,
    /// A business's points on the map, one per shop. Absent for every other
    /// Bond: a person keeps no stations, and a person's location is never
    /// public.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    stations: Vec<PublicStation>,
    pub_dress_url: String,
    /// The public slice of this Bond's `.bnd`. Experience totals are always
    /// present; zero is a Bond that has not published any. They are the
    /// owner's report (`authority: client`), not a service attestation of play.
    pub_info: PublicPubInfo,
}

#[derive(Debug, Serialize)]
struct PublicPubInfo {
    experience: PublicExperience,
}

#[derive(Debug, Serialize)]
struct PublicExperience {
    authority: &'static str,
    bond_xp: u64,
    avaia_xp: u64,
}

/// The Avaia a Bond owns, nested under it in the public projection.
///
/// `location` is the owner-published Avaia location (see
/// `IdentityRepository::read_avaia_location`); it is never the local walking
/// position described in `avaia-walk.md`, which stays device-only and is
/// never sent to this service.
#[derive(Debug, Serialize)]
struct PublicAvaiaProjection {
    pub_dress: String,
    // The chassis its owner chose; the bare one while nothing was chosen.
    avatar_model: String,
    /// The scale Core gives this Avaia's body; drawn uniformly, never shown.
    #[serde(skip_serializing_if = "Option::is_none")]
    avatar_scale: Option<f64>,
    configuration_state: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    location: Option<PublicAvaiaLocation>,
}

#[derive(Debug, Serialize)]
struct PublicAvaiaLocation {
    coordinate: GeoCoordinate,
}

#[derive(Debug, Serialize)]
struct ErrorEnvelope {
    error: ApiError,
}

#[derive(Debug, Serialize)]
struct ApiError {
    code: &'static str,
    message: &'static str,
}

#[derive(Debug, Serialize)]
struct PublicStations {
    stations: Vec<PublicStation>,
}

#[derive(Debug, Serialize)]
struct PublicStation {
    pub_dress: String,
    owner_pub_dress: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    caption: Option<String>,
    coordinate: GeoCoordinate,
}

impl From<crate::BusinessStation> for PublicStation {
    fn from(station: crate::BusinessStation) -> Self {
        Self {
            pub_dress: station.pub_dress,
            owner_pub_dress: station.owner_pub_dress,
            caption: station.caption,
            coordinate: station.coordinate,
        }
    }
}

#[cfg(test)]
mod tests {
    use axum::{
        body::{Body, to_bytes},
        http::{Request, StatusCode},
    };
    use serde_json::Value;
    use tower::ServiceExt as _;

    use super::router;
    use crate::{IdentityRepository, ProviderIdentity, PubDress};

    async fn app() -> axum::Router {
        let repository = IdentityRepository::connect("sqlite::memory:")
            .await
            .expect("repository");
        let address: PubDress = "0x1небо".parse().expect("pub_dress");
        repository
            .register(&address, &ProviderIdentity::telegram(42), 100)
            .await
            .expect("registration");
        router(repository)
    }

    async fn json(response: axum::response::Response) -> Value {
        let body = to_bytes(response.into_body(), 8192).await.expect("body");
        serde_json::from_slice(&body).expect("json")
    }

    #[tokio::test]
    async fn business_surface_requires_registered_business_and_keeps_points_unavailable() {
        let repository = IdentityRepository::connect("sqlite::memory:")
            .await
            .expect("repository");
        let owner: PubDress = "0xda-market".parse().expect("address");
        repository
            .register_business(&owner, 100)
            .await
            .expect("register");
        let app = router(repository);
        let response = app
            .clone()
            .oneshot(
                Request::get("/api/v1/identity/business?label=0xda-market")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.headers()["cache-control"], "no-store");
        let body = json(response).await;
        assert_eq!(body["schemaVersion"], 1);
        assert_eq!(body["pubDress"], "0xda-market");
        assert_eq!(body["directory"]["kind"], "unavailable");
        assert!(body.get("stations").is_none());
        let response = app
            .oneshot(
                Request::get("/api/v1/identity/public")
                    .header("host", "0xda-market.nilx.one")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(json(response).await["bond_type"], "business");
    }

    #[tokio::test]
    async fn business_surface_does_not_promote_person_or_allocate_unknown_label() {
        let app = app().await;
        for label in ["xn--0x1-dddt1cj", "0xda-market", "invalid.example"] {
            let response = app
                .clone()
                .oneshot(
                    Request::get(format!("/api/v1/identity/business?label={label}"))
                        .body(Body::empty())
                        .expect("request"),
                )
                .await
                .expect("response");
            assert_eq!(response.status(), StatusCode::NOT_FOUND);
        }
    }

    #[tokio::test]
    async fn resolves_the_stored_a_label_without_reversing_it_to_an_identity() {
        let app = app().await;
        let response = app
            .clone()
            .oneshot(
                Request::post("/api/v1/identity/url/resolve")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"label":"xn--0x1-dddt1cj"}"#))
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = json(response).await;
        assert_eq!(body["state"], "registered");
        assert_eq!(body["label"], "xn--0x1-dddt1cj");
    }

    #[tokio::test]
    async fn host_lookup_returns_the_readable_unicode_address() {
        let app = app().await;
        let response = app
            .oneshot(
                Request::get("/api/v1/identity/public")
                    .header("host", "xn--0x1-dddt1cj.nilx.one")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = json(response).await;
        assert_eq!(body["pub_dress"], "0x1небо");
        assert_eq!(body["pub_dress_url"], "https://0x1небо.nilx.one");
        // A Bond publishes no Avaia until its owner creates one.
        assert!(body["avaia"].is_null());
        // A person keeps no stations, and no location is public.
        assert!(body["stations"].is_null());
        assert!(body["location"].is_null());
        assert_eq!(body["pub_info"]["experience"]["authority"], "client");
        assert_eq!(body["pub_info"]["experience"]["bond_xp"], 0);
        assert_eq!(body["pub_info"]["experience"]["avaia_xp"], 0);
    }

    #[tokio::test]
    async fn public_projection_nests_the_published_avaia_location_under_its_bond() {
        let repository = IdentityRepository::connect("sqlite::memory:")
            .await
            .expect("repository");
        let address: PubDress = "0x1sky".parse().expect("pub_dress");
        repository
            .register(&address, &ProviderIdentity::telegram(43), 100)
            .await
            .expect("registration");
        let avaia: crate::AvaiaPubDress = "x1skai".parse().expect("Avaia");
        repository
            .configure_owned_avaia(&address, &avaia, 100)
            .await
            .expect("explicit Avaia creation");
        let chosen = repository
            .set_avatar_model(address.as_str(), "adam-study")
            .await
            .expect("choose the Bond's human study");
        assert!(chosen);
        let coordinate =
            crate::GeoCoordinate::from_degrees(30.5234, 50.4501).expect("valid coordinate");
        repository
            .write_avaia_location(
                &address,
                crate::AvaiaLocation::new(coordinate, crate::DecimalU64::new(200)),
            )
            .await
            .expect("publish Avaia location");

        let repository_handle = repository.clone();
        let response = router(repository)
            .oneshot(
                Request::get("/api/v1/identity/public")
                    .header("host", "0x1sky.nilx.one")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = json(response).await;
        assert_eq!(body["pub_dress"], "0x1sky");
        assert_eq!(body["avaia"]["pub_dress"], "x1skai");
        assert_eq!(body["avaia"]["avatar_model"], "avaia");
        let scale = body["avaia"]["avatar_scale"]
            .as_f64()
            .expect("every Avaia has a scale");
        assert!(
            (1200.0 / 1659.0..=1400.0 / 1659.0).contains(&scale),
            "{scale}"
        );

        // Once its owner chooses a chassis, the public Bond draws that one.
        assert!(
            repository_handle
                .set_avaia_avatar_model(address.as_str(), "avaia-cleaner")
                .await
                .expect("choose the Avaia's chassis")
        );
        let response = router(repository_handle)
            .oneshot(
                Request::get("/api/v1/identity/public")
                    .header("host", "0x1sky.nilx.one")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            json(response).await["avaia"]["avatar_model"],
            "avaia-cleaner"
        );
        assert_eq!(
            body["avaia"]["location"]["coordinate"]["longitude_e7"],
            "305234000"
        );
        assert_eq!(
            body["avaia"]["location"]["coordinate"]["latitude_e7"],
            "504501000"
        );
    }

    #[tokio::test]
    async fn public_projection_includes_the_published_experience() {
        let repository = IdentityRepository::connect("sqlite::memory:")
            .await
            .expect("repository");
        let address: PubDress = "0x1sky".parse().expect("pub_dress");
        repository
            .register(&address, &ProviderIdentity::telegram(44), 100)
            .await
            .expect("registration");
        repository
            .publish_experience(
                &address,
                Some(crate::repository::PubInfoExperience {
                    bond_xp: 90,
                    avaia_xp: 45,
                }),
                &[crate::repository::ExperienceAward {
                    id: "xp:public".to_owned(),
                    earner: crate::repository::ExperienceEarner::Bond,
                    amount: 30,
                }],
                300,
            )
            .await
            .expect("publish experience");

        let response = router(repository)
            .oneshot(
                Request::get("/api/v1/identity/public")
                    .header("host", "0x1sky.nilx.one")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = json(response).await;
        assert_eq!(body["pub_info"]["experience"]["authority"], "client");
        assert_eq!(body["pub_info"]["experience"]["bond_xp"], 120);
        assert_eq!(body["pub_info"]["experience"]["avaia_xp"], 45);
        assert!(body["avaia"].is_null());
    }

    #[tokio::test]
    async fn mixed_case_host_resolves_the_stored_allocation() {
        let app = app().await;
        let response = app
            .oneshot(
                Request::get("/api/v1/identity/public")
                    .header("host", "XN--0X1-DDDT1CJ.NILX.ONE.")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = json(response).await;
        assert_eq!(body["pub_dress"], "0x1небо");
    }

    #[tokio::test]
    async fn an_unallocated_host_is_not_reverse_decoded_into_a_bond() {
        let app = app().await;
        let response = app
            .oneshot(
                Request::get("/api/v1/identity/public")
                    .header("host", "0x1other.nilx.one")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn malformed_multi_label_host_is_not_a_bond() {
        let app = app().await;
        let response = app
            .oneshot(
                Request::get("/api/v1/identity/public")
                    .header("host", "xn--0x1-dddt1cj.preview.nilx.one")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn root_and_service_hosts_stay_outside_the_bond_namespace() {
        let app = app().await;
        for host in ["nilx.one", "www.nilx.one", "api.nilx.one"] {
            let response = app
                .clone()
                .oneshot(
                    Request::get("/api/v1/identity/public")
                        .header("host", host)
                        .body(Body::empty())
                        .expect("request"),
                )
                .await
                .expect("response");
            assert_eq!(response.status(), StatusCode::NOT_FOUND, "host={host}");
        }
    }

    #[tokio::test]
    async fn stations_are_public_and_name_their_business() {
        let repository = IdentityRepository::connect("sqlite::memory:")
            .await
            .expect("repository");
        let owner: PubDress = "0xda-market".parse().expect("pub_dress");
        repository
            .register(&owner, &ProviderIdentity::telegram(44), 100)
            .await
            .expect("registration");
        repository
            .set_role(&owner, crate::BondAccessRole::Business)
            .await
            .expect("role");
        let station = crate::StationPubDress::for_owner(&owner, "0xda-market-zoloti-vorota")
            .expect("station");
        let at = crate::GeoCoordinate::from_degrees(30.5131, 50.4489).expect("coordinate");
        repository
            .station_business_avaia(&owner, &station, Some("xda-market Золоті Ворота"), at, 101)
            .await
            .expect("station");

        let response = router(repository)
            .oneshot(
                Request::get("/api/v1/identity/stations")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = json(response).await;
        let expected = serde_json::json!({
            "stations": [{
                "pub_dress": "0xda-market-zoloti-vorota",
                "owner_pub_dress": "0xda-market",
                "caption": "xda-market Золоті Ворота",
                "coordinate": serde_json::to_value(at).expect("coordinate"),
            }]
        });
        assert_eq!(body, expected);
    }

    #[tokio::test]
    async fn a_business_card_lists_every_point_it_keeps() {
        let repository = IdentityRepository::connect("sqlite::memory:")
            .await
            .expect("repository");
        let owner: PubDress = "0xda-market".parse().expect("pub_dress");
        repository
            .register_business(&owner, 100)
            .await
            .expect("register");
        for (at_time, caption, longitude, latitude) in [
            (101, "xda-market Золоті Ворота", 30.5131, 50.4489),
            (102, "xda-market Батьківщина-Мати", 30.5632, 50.4265),
        ] {
            let formed = crate::StationPubDress::from_caption(&owner, caption).expect("caption");
            let at = crate::GeoCoordinate::from_degrees(longitude, latitude).expect("coordinate");
            repository
                .station_business_avaia(&owner, &formed.address, Some(&formed.caption), at, at_time)
                .await
                .expect("station");
        }

        let response = router(repository)
            .oneshot(
                Request::get("/api/v1/identity/public")
                    .header("host", "0xda-market.nilx.one")
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = json(response).await;
        assert!(body["location"].is_null());
        let stations = body["stations"].as_array().expect("stations");
        assert_eq!(stations.len(), 2);
        assert_eq!(stations[0]["pub_dress"], "0xda-market-zoloti-vorota");
        assert_eq!(stations[0]["caption"], "xda-market Золоті Ворота");
        assert_eq!(stations[1]["pub_dress"], "0xda-market-batkivshchyna-maty");
    }
}

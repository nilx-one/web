// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

use std::str::FromStr;

use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode, header},
};
use base64::engine::general_purpose::STANDARD;
use sha2::Sha256;
use tower::ServiceExt as _;

use super::*;
use crate::aiaiaiai_sign_in::{SignInClient, SignInClientConfig, SignInError, SignInFlow};

const ORIGIN: &str = "https://auth.aiaiaiai.org";
const HOST_NAME: &str = "auth.aiaiaiai.org";
const CALLBACK: &str = "https://nilx.one/api/v1/auth/aiaiaiai/callback";
const SECRET: &str = "a-client-secret-of-thirty-two-bytes!";
const PASSWORD: &str = "correct horse battery";

fn native_auth() -> NativeAuthConfig {
    NativeAuthConfig::new([7_u8; 32], [8_u8; 32]).expect("native auth config")
}

fn clients() -> String {
    let digest: String = Sha256::digest(SECRET.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    serde_json::json!([{
        "client_id": "0x1",
        "name": "0x1",
        "redirect_uris": [CALLBACK],
        "secret_sha256": digest,
        "pub_dress": true,
    }])
    .to_string()
}

fn issuer_config() -> IssuerConfig {
    IssuerConfig::new(ORIGIN, &URL_SAFE_NO_PAD.encode([3_u8; 32]), &clients())
        .expect("issuer config")
}

struct Fixture {
    _database: tempfile::NamedTempFile,
    url: String,
    repository: IdentityRepository,
    issuer: Router,
    client: SignInClient,
}

/// An issuer with one Bond (`0x0sky`) and a Core client that reaches it over
/// real HTTP on loopback, as the deployment's back channel does.
async fn fixture() -> Fixture {
    let database = tempfile::NamedTempFile::new().expect("database");
    let url = format!("sqlite://{}", database.path().display());
    let repository = IdentityRepository::connect(&url).await.expect("repository");
    let engine = native_auth().password_engine();
    let hash = engine.hash(&engine.validate(PASSWORD).unwrap()).unwrap();
    let outcome = repository
        .register_native_password(
            &PubDress::from_str("0x0sky").unwrap(),
            &hash,
            engine.hash_version(),
            b"fixture-registration",
            1,
        )
        .await
        .expect("register");
    assert!(matches!(outcome, NativeRegistrationOutcome::Registered(_)));
    let issuer = router(issuer_config(), repository.clone(), native_auth());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let served = issuer.clone();
    tokio::spawn(async move { axum::serve(listener, served).await });
    let client = SignInClient::new(
        SignInClientConfig::new(
            ORIGIN,
            Some(&format!("http://{address}")),
            "0x1",
            SECRET,
            CALLBACK,
        )
        .unwrap(),
    );
    Fixture {
        _database: database,
        url,
        repository,
        issuer,
        client,
    }
}

async fn send(
    router: &Router,
    request: Request<Body>,
) -> (StatusCode, axum::http::HeaderMap, String) {
    let response = router.clone().oneshot(request).await.expect("response");
    let status = response.status();
    let headers = response.headers().clone();
    let body = to_bytes(response.into_body(), 1 << 20).await.unwrap();
    (status, headers, String::from_utf8_lossy(&body).into_owned())
}

fn get(uri: &str) -> Request<Body> {
    Request::get(uri)
        .header(header::HOST, HOST_NAME)
        .body(Body::empty())
        .unwrap()
}

fn post_form(uri: &str, cookie: &str, fields: &[(&str, &str)]) -> Request<Body> {
    let body: String = url::form_urlencoded::Serializer::new(String::new())
        .extend_pairs(fields)
        .finish();
    Request::post(uri)
        .header(header::HOST, HOST_NAME)
        .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
        .header(header::COOKIE, cookie)
        .body(Body::from(body))
        .unwrap()
}

fn hidden_request(html: &str) -> String {
    let marker = "name=\"request\" value=\"";
    let start = html.find(marker).expect("request field") + marker.len();
    html[start..].split('"').next().unwrap().to_owned()
}

fn cookie_pair(headers: &axum::http::HeaderMap, name: &str) -> String {
    headers
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .find(|value| value.starts_with(&format!("{name}=")))
        .and_then(|value| value.split(';').next())
        .unwrap_or_else(|| panic!("{name} cookie"))
        .to_owned()
}

fn location(headers: &axum::http::HeaderMap) -> Url {
    Url::parse(
        headers
            .get(header::LOCATION)
            .expect("location")
            .to_str()
            .unwrap(),
    )
    .unwrap()
}

fn query(url: &Url, key: &str) -> Option<String> {
    url.query_pairs()
        .find(|(name, _)| name == key)
        .map(|(_, value)| value.into_owned())
}

fn path_and_query(url: &Url) -> String {
    format!("{}?{}", url.path(), url.query().unwrap_or_default())
}

/// Opens the page for a fresh authorization request; returns the signed
/// request field and the browser-binding cookie.
async fn open_page(fixture: &Fixture) -> (SignInTransaction, String, String) {
    let (url, transaction) = fixture.client.begin().unwrap();
    let (status, headers, html) = send(&fixture.issuer, get(&path_and_query(&url))).await;
    assert_eq!(status, StatusCode::OK, "{html}");
    assert!(html.contains("autocomplete=\"username\""));
    (
        transaction,
        hidden_request(&html),
        cookie_pair(&headers, BROWSER_COOKIE),
    )
}

async fn sign_in_with(
    fixture: &Fixture,
    password: &str,
) -> (SignInTransaction, StatusCode, axum::http::HeaderMap, String) {
    let (transaction, request, cookie) = open_page(fixture).await;
    let (status, _, html) = send(
        &fixture.issuer,
        post_form(
            "/authorize",
            &cookie,
            &[
                ("request", &request),
                ("step", "identify"),
                ("pub_dress", "0x0sky"),
            ],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(html.contains("autocomplete=\"current-password\""), "{html}");
    let (status, headers, html) = send(
        &fixture.issuer,
        post_form(
            "/authorize",
            &cookie,
            &[
                ("request", &request),
                ("step", "sign_in"),
                ("pub_dress", "0x0sky"),
                ("password", password),
            ],
        ),
    )
    .await;
    (transaction, status, headers, html)
}

use crate::aiaiaiai_sign_in::SignInTransaction;

#[tokio::test]
async fn a_password_sign_in_reaches_the_client_as_a_verified_pairwise_subject() {
    let fixture = fixture().await;
    let (transaction, status, headers, _) = sign_in_with(&fixture, PASSWORD).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let back = location(&headers);
    assert_eq!(
        format!("{}{}", back.origin().ascii_serialization(), back.path()),
        CALLBACK
    );
    assert_eq!(
        query(&back, "state").as_deref(),
        Some(transaction.state.as_str())
    );
    cookie_pair(&headers, REMEMBERED_COOKIE);
    let code = query(&back, "code").expect("code");

    let now = now_unix_seconds().unwrap();
    let verified = fixture
        .client
        .complete(&code, &transaction, now)
        .await
        .expect("verified");
    assert_eq!(verified.issuer, ORIGIN);
    assert_eq!(verified.pub_dress.as_deref(), Some("0x0sky"));
    let expected = fixture
        .repository
        .client_pairwise_subject(
            &PubDress::from_str("0x0sky").unwrap(),
            "0x1",
            &native_auth().secret_digester(),
        )
        .await
        .unwrap()
        .unwrap();
    assert_eq!(verified.subject, expected);

    // A code is spent by its first exchange.
    assert_eq!(
        fixture.client.complete(&code, &transaction, now).await,
        Err(SignInError::CodeRejected)
    );
}

#[tokio::test]
async fn a_wrong_password_issues_no_code() {
    let fixture = fixture().await;
    let (_, status, headers, html) = sign_in_with(&fixture, "not the password").await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(headers.get(header::LOCATION).is_none());
    assert!(html.contains("incorrect"), "{html}");
}

#[tokio::test]
async fn registration_creates_the_account_with_its_password_and_signs_in() {
    let fixture = fixture().await;
    let (transaction, request, cookie) = open_page(&fixture).await;
    let (_, _, html) = send(
        &fixture.issuer,
        post_form(
            "/authorize",
            &cookie,
            &[
                ("request", &request),
                ("step", "identify"),
                ("pub_dress", "0x0new"),
            ],
        ),
    )
    .await;
    assert!(html.contains("autocomplete=\"new-password\""), "{html}");
    let register = |confirm: &'static str| {
        post_form(
            "/authorize",
            &cookie,
            &[
                ("request", &request),
                ("step", "register"),
                ("pub_dress", "0x0new"),
                ("password", "a new long password"),
                ("password_confirm", confirm),
            ],
        )
    };
    let (status, _, html) = send(&fixture.issuer, register("something else")).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(html.contains("do not match"), "{html}");
    let (status, headers, _) = send(&fixture.issuer, register("a new long password")).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let code = query(&location(&headers), "code").expect("code");
    let verified = fixture
        .client
        .complete(&code, &transaction, now_unix_seconds().unwrap())
        .await
        .unwrap();
    assert_eq!(verified.pub_dress.as_deref(), Some("0x0new"));
    let credential = fixture
        .repository
        .find_native_credential(&PubDress::from_str("0x0new").unwrap())
        .await
        .unwrap()
        .expect("the new Bond has a password");
    assert!(credential.active);
}

#[tokio::test]
async fn an_unknown_client_or_redirect_never_redirects() {
    let fixture = fixture().await;
    let (url, _) = fixture.client.begin().unwrap();
    let mut other = url.clone();
    let pairs: Vec<(String, String)> = url.query_pairs().into_owned().collect();
    for (field, value) in [
        ("client_id", "evil"),
        ("redirect_uri", "https://evil.example/cb"),
    ] {
        other.query_pairs_mut().clear();
        for (key, original) in &pairs {
            other
                .query_pairs_mut()
                .append_pair(key, if key == field { value } else { original });
        }
        let (status, headers, _) = send(&fixture.issuer, get(&path_and_query(&other))).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{field}");
        assert!(headers.get(header::LOCATION).is_none(), "{field}");
    }
}

#[tokio::test]
async fn a_request_without_pkce_is_sent_back_with_an_error() {
    let fixture = fixture().await;
    let uri = format!(
        "/authorize?response_type=code&client_id=0x1&redirect_uri={}&scope=openid&state=s&nonce=n",
        url::form_urlencoded::byte_serialize(CALLBACK.as_bytes()).collect::<String>()
    );
    let (status, headers, _) = send(&fixture.issuer, get(&uri)).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let back = location(&headers);
    assert_eq!(query(&back, "error").as_deref(), Some("invalid_request"));
    assert_eq!(query(&back, "state").as_deref(), Some("s"));
}

#[tokio::test]
async fn the_page_is_served_only_on_the_issuer_host() {
    let fixture = fixture().await;
    let (url, _) = fixture.client.begin().unwrap();
    let request = Request::get(path_and_query(&url))
        .header(header::HOST, "nilx.one")
        .body(Body::empty())
        .unwrap();
    let (status, _, _) = send(&fixture.issuer, request).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_form_posted_without_the_browser_binding_is_refused() {
    let fixture = fixture().await;
    let (_, request, _) = open_page(&fixture).await;
    let (status, headers, _) = send(
        &fixture.issuer,
        post_form(
            "/authorize",
            &format!("{BROWSER_COOKIE}=someone-else"),
            &[
                ("request", &request),
                ("step", "sign_in"),
                ("pub_dress", "0x0sky"),
                ("password", PASSWORD),
            ],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(headers.get(header::LOCATION).is_none());
}

#[tokio::test]
async fn the_token_endpoint_refuses_a_wrong_secret_or_verifier_and_spends_the_code() {
    let fixture = fixture().await;
    let (transaction, status, headers, _) = sign_in_with(&fixture, PASSWORD).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let code = query(&location(&headers), "code").unwrap();
    let exchange = |secret: &str, verifier: &str| {
        let body: String = url::form_urlencoded::Serializer::new(String::new())
            .extend_pairs([
                ("grant_type", "authorization_code"),
                ("code", code.as_str()),
                ("redirect_uri", CALLBACK),
                ("code_verifier", verifier),
            ])
            .finish();
        Request::post("/token")
            .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
            .header(
                header::AUTHORIZATION,
                format!("Basic {}", STANDARD.encode(format!("0x1:{secret}"))),
            )
            .body(Body::from(body))
            .unwrap()
    };
    let (status, _, body) = send(
        &fixture.issuer,
        exchange("wrong-secret", &transaction.code_verifier),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{body}");
    let wrong_verifier = "x".repeat(43);
    let (status, _, body) = send(&fixture.issuer, exchange(SECRET, &wrong_verifier)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(body.contains("invalid_grant"));
    // The failed exchange spent the code; the right verifier is now too late.
    let (status, _, _) = send(
        &fixture.issuer,
        exchange(SECRET, &transaction.code_verifier),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn discovery_and_keys_describe_an_eddsa_pairwise_issuer() {
    let fixture = fixture().await;
    let (_, _, body) = send(&fixture.issuer, get("/.well-known/openid-configuration")).await;
    let discovery: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(discovery["issuer"], ORIGIN);
    assert_eq!(
        discovery["subject_types_supported"],
        serde_json::json!(["pairwise"])
    );
    assert_eq!(
        discovery["id_token_signing_alg_values_supported"],
        serde_json::json!(["EdDSA"])
    );
    let (_, _, body) = send(&fixture.issuer, get("/.well-known/jwks.json")).await;
    let keys: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(keys["keys"][0]["crv"], "Ed25519");
    assert!(
        keys["keys"][0].get("d").is_none(),
        "the private key never leaves"
    );
}

#[test]
fn configuration_refuses_unsafe_clients() {
    let key = URL_SAFE_NO_PAD.encode([3_u8; 32]);
    assert_eq!(
        IssuerConfig::new("http://auth.aiaiaiai.org", &key, &clients()).err(),
        Some(IssuerConfigError::Origin)
    );
    assert_eq!(
        IssuerConfig::new(ORIGIN, "short", &clients()).err(),
        Some(IssuerConfigError::SigningKey)
    );
    let http_redirect = clients().replace("https://nilx.one", "http://nilx.one");
    assert!(matches!(
        IssuerConfig::new(ORIGIN, &key, &http_redirect),
        Err(IssuerConfigError::Clients(_))
    ));
    let bad_hash = serde_json::json!([{ "client_id": "0x1", "name": "0x1", "redirect_uris": [CALLBACK], "secret_sha256": "00" }]);
    assert!(matches!(
        IssuerConfig::new(ORIGIN, &key, &bad_hash.to_string()),
        Err(IssuerConfigError::Clients(_))
    ));
}

/// The whole 0x1 path: the site's start route, the issuer page, and the
/// callback that attaches the 0x1 profile through Core and opens a product
/// session. No native session is minted from the public address.
#[tokio::test]
async fn the_0x1_site_signs_in_through_the_issuer_and_gets_a_product_session() {
    use crate::{
        product_sign_in::{PRODUCT_SESSION_COOKIE, ProductSignIn},
        public_info::{PublicInfoRepository, PublicInfoService},
    };

    let fixture = fixture().await;
    // 0x1 has one database: the product tables open in the same file as the
    // rest of its state.
    let product = PublicInfoRepository::connect(&fixture.url)
        .await
        .expect("product repository");
    let service = PublicInfoService::new(
        SignInFlow::new(fixture.client.clone(), native_auth().secret_digester()),
        product,
    )
    .expect("0x1 client");
    let site = crate::product_sign_in::router(Some(ProductSignIn::new(service, &native_auth())));

    let (status, _, body) = send(
        &site,
        Request::get("/api/v1/auth/aiaiaiai/config")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.contains("\"enabled\":true"), "{body}");

    let provider = Request::get("/api/v1/auth/aiaiaiai/start?provider=discord")
        .body(Body::empty())
        .unwrap();
    let (status, headers, _) = send(&site, provider).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let to_issuer = location(&headers);
    assert_eq!(to_issuer.path(), "/0x1");
    assert!(
        to_issuer
            .query_pairs()
            .any(|(key, value)| key == "provider" && value == "discord")
    );
    assert!(
        to_issuer
            .query_pairs()
            .any(|(key, value)| key == "code_challenge_method" && value == "S256")
    );

    let start = Request::get("/api/v1/auth/aiaiaiai/start?return=/map&resume=0x0sky")
        .body(Body::empty())
        .unwrap();
    let (status, headers, _) = send(&site, start).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let transaction_cookie = cookie_pair(&headers, "__Host-0x1_aiaiaiai");
    let to_issuer = location(&headers);
    assert_eq!(to_issuer.origin().ascii_serialization(), ORIGIN);
    assert_eq!(to_issuer.path(), "/0x1");
    assert!(
        to_issuer
            .query_pairs()
            .any(|(key, value)| key == "resume" && value == "0x0sky")
    );

    let (_, page_headers, html) = send(&fixture.issuer, get(&path_and_query(&to_issuer))).await;
    let request = hidden_request(&html);
    let browser = cookie_pair(&page_headers, BROWSER_COOKIE);
    let (status, headers, _) = send(
        &fixture.issuer,
        post_form(
            "/authorize",
            &browser,
            &[
                ("request", &request),
                ("step", "sign_in"),
                ("pub_dress", "0x0sky"),
                ("password", PASSWORD),
            ],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let back = location(&headers);

    let legacy_cookie = crate::api::SESSION_COOKIE;
    let callback_cookies = format!("{transaction_cookie}; {legacy_cookie}=previous-session");
    let callback = Request::get(path_and_query(&back))
        .header(header::COOKIE, &callback_cookies)
        .body(Body::empty())
        .unwrap();
    let (status, headers, body) = send(&site, callback).await;
    assert_eq!(status, StatusCode::SEE_OTHER, "{body}");
    assert_eq!(headers.get(header::LOCATION).unwrap(), "/map");
    let session = cookie_pair(&headers, PRODUCT_SESSION_COOKIE);
    let cookies: Vec<&str> = headers
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .collect();
    assert!(
        cookies
            .iter()
            .find(|cookie| cookie.starts_with(&format!("{legacy_cookie}=")))
            .is_some_and(|cookie| {
                cookie.starts_with(&format!("{legacy_cookie}=;")) && cookie.contains("Max-Age=0")
            }),
        "an AIS sign-in clears the previous native cookie: {cookies:?}"
    );
    assert!(
        cookies
            .iter()
            .any(|cookie| cookie.starts_with("__Host-0x1_aiaiaiai=;")),
        "the transaction cookie is cleared: {cookies:?}"
    );

    // The session answers with Core's public DTO and nothing else.
    let read = |cookie: &str| {
        Request::get("/api/v1/product/session")
            .header(header::COOKIE, cookie)
            .body(Body::empty())
            .unwrap()
    };
    let (status, _, body) = send(&site, read(&session)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let profile: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(profile["profile"]["pub_dress"], "0x0sky");
    let profile_id = profile["profile"]["profile_id"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(
        !body.contains("subject") && !body.contains("issuer"),
        "{body}"
    );

    // The code was spent: replaying the callback opens nothing.
    let replay = Request::get(path_and_query(&back))
        .header(header::COOKIE, &callback_cookies)
        .body(Body::empty())
        .unwrap();
    let (_, headers, _) = send(&site, replay).await;
    assert!(
        headers
            .get(header::LOCATION)
            .unwrap()
            .to_str()
            .unwrap()
            .starts_with("/?auth_error="),
    );

    assert!(
        headers
            .get_all(header::SET_COOKIE)
            .iter()
            .filter_map(|value| value.to_str().ok())
            .all(|cookie| !cookie.starts_with(&format!("{legacy_cookie}="))),
        "a failed callback leaves the native cookie alone"
    );

    // Mutations need the CSRF header and the session, in that order.
    let publish = |cookie: Option<&str>, csrf: bool, body: &str| {
        let mut request = Request::post("/api/v1/product/experience")
            .header(header::CONTENT_TYPE, "application/json");
        if let Some(cookie) = cookie {
            request = request.header(header::COOKIE, cookie);
        }
        if csrf {
            request = request.header("x-0x1-csrf", "1");
        }
        request.body(Body::from(body.to_owned())).unwrap()
    };
    let carry = r#"{"bond_xp":120,"avaia_xp":45}"#;
    let (status, _, _) = send(&site, publish(Some(&session), false, carry)).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _, _) = send(&site, publish(None, true, carry)).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _, body) = send(&site, publish(Some(&session), true, carry)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(body.contains("\"bond_xp\":120"), "{body}");
    let too_much = r#"{"bond_xp":1000000001,"avaia_xp":0}"#;
    let (status, _, _) = send(&site, publish(Some(&session), true, too_much)).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);

    // Anyone may read the public projection by product id, and only that.
    let public = |id: &str| {
        Request::get(format!("/api/v1/product/profiles/{id}"))
            .body(Body::empty())
            .unwrap()
    };
    let (status, _, body) = send(&site, public(&profile_id)).await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.contains("\"bond_xp\":120"), "{body}");
    let (status, _, _) = send(&site, public(&"0".repeat(32))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _, _) = send(&site, public("0x0sky")).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "a public name is not a key");

    // A forged state never reaches the issuer's token endpoint.
    let mut forged = back.clone();
    forged
        .query_pairs_mut()
        .clear()
        .append_pair("code", "x")
        .append_pair("state", "forged");
    let callback = Request::get(path_and_query(&forged))
        .header(header::COOKIE, &transaction_cookie)
        .body(Body::empty())
        .unwrap();
    let (_, headers, _) = send(&site, callback).await;
    assert_eq!(
        headers.get(header::LOCATION).unwrap(),
        "/?auth_error=aiaiaiai_sign_in_invalid"
    );

    // Sign-out needs CSRF, ends the session on the server, and clears the cookie.
    let sign_out = |csrf: bool| {
        let mut request =
            Request::post("/api/v1/product/session/sign-out").header(header::COOKIE, &session);
        if csrf {
            request = request.header("x-0x1-csrf", "1");
        }
        request.body(Body::empty()).unwrap()
    };
    let (status, _, _) = send(&site, sign_out(false)).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _, _) = send(&site, read(&session)).await;
    assert_eq!(
        status,
        StatusCode::OK,
        "a refused sign-out leaves the session"
    );
    let (status, headers, _) = send(&site, sign_out(true)).await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        headers
            .get(header::SET_COOKIE)
            .unwrap()
            .to_str()
            .unwrap()
            .starts_with("__Host-0x1_product=;")
    );
    let (status, headers, _) = send(&site, read(&session)).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(
        headers.get(header::SET_COOKIE).is_some(),
        "a dead cookie is cleared"
    );

    // One file holds both the legacy tables and the product tables, and this
    // sign-in left no link in the legacy ones.
    let database = sqlx::SqlitePool::connect(&fixture.url)
        .await
        .expect("0x1 database");
    let tables: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'table' \
         AND name IN ('public_profiles', 'product_sessions', 'aiaiaiai_accounts', 'native_credentials') \
         ORDER BY name",
    )
    .fetch_all(&database)
    .await
    .expect("tables");
    assert_eq!(
        tables,
        [
            "aiaiaiai_accounts",
            "native_credentials",
            "product_sessions",
            "public_profiles"
        ]
    );
    let links: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM aiaiaiai_accounts")
        .fetch_one(&database)
        .await
        .expect("count");
    assert_eq!(links, 0);
}

/// Signs `0x0sky` in on the issuer page the site sent the browser to and
/// returns the callback URL AIS redirects back with.
async fn issuer_sign_in(fixture: &Fixture, to_issuer: &Url) -> Url {
    let (_, page_headers, html) = send(&fixture.issuer, get(&path_and_query(to_issuer))).await;
    let request = hidden_request(&html);
    let browser = cookie_pair(&page_headers, BROWSER_COOKIE);
    let (status, headers, _) = send(
        &fixture.issuer,
        post_form(
            "/authorize",
            &browser,
            &[
                ("request", &request),
                ("step", "sign_in"),
                ("pub_dress", "0x0sky"),
                ("password", PASSWORD),
            ],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    location(&headers)
}

/// #621: the owner of a fresh native Bond session proves the same person in
/// AIS through a migration-only transaction, confirms explicitly, and Core
/// attaches the existing Bond. Afterwards an ordinary AIS sign-in restores
/// the attached profile and the legacy session is gone.
#[tokio::test]
async fn an_existing_bond_owner_attaches_an_ais_identity_through_the_migration_flow() {
    use crate::{
        TokenFactory,
        product_sign_in::{
            LegacyMigration, MIGRATION_HANDLE_COOKIE, PRODUCT_SESSION_COOKIE, ProductSignIn,
        },
        public_info::{LegacyBondMigrationRepository, PublicInfoRepository, PublicInfoService},
    };

    let fixture = fixture().await;
    let product = PublicInfoRepository::connect(&fixture.url)
        .await
        .expect("product repository");
    let service = PublicInfoService::new(
        SignInFlow::new(fixture.client.clone(), native_auth().secret_digester()),
        product.clone(),
    )
    .expect("0x1 client");
    let store = LegacyBondMigrationRepository::prepare(product)
        .await
        .expect("one SQLite store");
    let migration = LegacyMigration::new(
        SignInFlow::legacy_migration(fixture.client.clone(), native_auth().secret_digester())
            .expect("0x1 migration flow"),
        store,
        native_auth().secret_digester(),
    )
    .expect("a migration flow");
    // An ordinary product flow is never accepted as the migration flow.
    assert!(
        LegacyMigration::new(
            SignInFlow::new(fixture.client.clone(), native_auth().secret_digester()),
            LegacyBondMigrationRepository::prepare(
                PublicInfoRepository::connect(&fixture.url).await.unwrap()
            )
            .await
            .unwrap(),
            native_auth().secret_digester(),
        )
        .is_none()
    );
    let site = crate::product_sign_in::router_with_migration(
        Some(ProductSignIn::new(service, &native_auth())),
        Some(migration),
    );

    // A fresh, password-authenticated native session for the existing Bond.
    let now = crate::browser_web_auth::now_unix_seconds().unwrap();
    let native = TokenFactory::session().unwrap();
    let native_hash = native_auth()
        .secret_digester()
        .digest("native-session", &native);
    assert!(
        fixture
            .repository
            .create_native_session(
                &native_hash,
                "0x0sky",
                now,
                now + 3600,
                "Browser",
                true,
                None
            )
            .await
            .expect("native session"),
        "the only session is the active one"
    );
    let native_cookie = format!("__Host-0x1_session={native}");

    let start = |cookie: Option<&str>, csrf: bool| {
        let mut request = Request::post("/api/v1/auth/aiaiaiai/migrate/start");
        if let Some(cookie) = cookie {
            request = request.header(header::COOKIE, cookie);
        }
        if csrf {
            request = request.header("x-0x1-csrf", "1");
        }
        request.body(Body::empty()).unwrap()
    };
    let (status, _, _) = send(&site, start(Some(&native_cookie), false)).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "start needs CSRF");
    let (status, _, body) = send(&site, start(None, true)).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{body}");
    assert!(body.contains("fresh_bond_sign_in_required"), "{body}");
    // Someone already signed in through aiaiaiai has nothing to move.
    let (status, _, body) = send(&site, start(Some("__Host-0x1_product=0x1s_someone"), true)).await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert!(body.contains("already_aiaiaiai"), "{body}");

    let (status, headers, body) = send(&site, start(Some(&native_cookie), true)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let handle = cookie_pair(&headers, MIGRATION_HANDLE_COOKIE);
    let transaction = cookie_pair(&headers, "__Host-0x1_aiaiaiai_migration");
    let set_cookies: Vec<&str> = headers
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .collect();
    assert!(
        set_cookies
            .iter()
            .any(|cookie| cookie.starts_with("__Host-0x1_aiaiaiai=;")),
        "starting migration clears an ordinary sign-in transaction: {set_cookies:?}"
    );
    let started: serde_json::Value = serde_json::from_str(&body).unwrap();
    let to_issuer = Url::parse(started["authorization_url"].as_str().unwrap()).unwrap();
    assert_eq!(to_issuer.origin().ascii_serialization(), ORIGIN);

    // A second start for the same native proof is refused while one is live.
    let (status, _, body) = send(&site, start(Some(&native_cookie), true)).await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");

    // Confirming before AIS has verified anything attaches nothing.
    let all = format!("{native_cookie}; {handle}; {transaction}");
    let confirm = |cookie: &str, csrf: bool| {
        let mut request =
            Request::post("/api/v1/auth/aiaiaiai/migrate/confirm").header(header::COOKIE, cookie);
        if csrf {
            request = request.header("x-0x1-csrf", "1");
        }
        request.body(Body::empty()).unwrap()
    };
    let (status, _, body) = send(&site, confirm(&all, true)).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{body}");
    assert!(body.contains("aiaiaiai_proof_invalid"), "{body}");

    let back = issuer_sign_in(&fixture, &to_issuer).await;
    let callback = |cookie: &str| {
        Request::get(path_and_query(&back))
            .header(header::COOKIE, cookie)
            .body(Body::empty())
            .unwrap()
    };
    // Without the handle the callback proves nothing and spends nothing.
    let (status, headers, _) =
        send(&site, callback(&format!("{native_cookie}; {transaction}"))).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    assert_eq!(
        headers.get(header::LOCATION).unwrap(),
        "/?migration_error=migration_expired"
    );
    let (status, headers, body) = send(&site, callback(&all)).await;
    assert_eq!(status, StatusCode::SEE_OTHER, "{body}");
    assert_eq!(
        headers.get(header::LOCATION).unwrap(),
        "/?migration=confirm"
    );
    assert!(
        !headers
            .get_all(header::SET_COOKIE)
            .iter()
            .filter_map(|value| value.to_str().ok())
            .any(|cookie| cookie.starts_with(PRODUCT_SESSION_COOKIE)),
        "a migration callback opens no product session"
    );
    // The code is spent: a replay records nothing new.
    let (_, headers, _) = send(&site, callback(&all)).await;
    assert!(
        headers
            .get(header::LOCATION)
            .unwrap()
            .to_str()
            .unwrap()
            .starts_with("/?migration_error="),
    );

    let database = sqlx::SqlitePool::connect(&fixture.url)
        .await
        .expect("0x1 database");
    let bindings = || async {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM legacy_bond_bindings")
            .fetch_one(&database)
            .await
            .unwrap()
    };
    assert_eq!(bindings().await, 0, "verification alone is not consent");

    let (status, _, _) = send(&site, confirm(&all, false)).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "confirm needs CSRF");
    assert_eq!(bindings().await, 0);
    let (status, headers, body) = send(&site, confirm(&all, true)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(body.contains("\"attached\":true"), "{body}");
    let cleared: Vec<&str> = headers
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .collect();
    assert!(
        cleared
            .iter()
            .any(|c| c.starts_with("__Host-0x1_session=;")),
        "{cleared:?}"
    );
    assert!(
        cleared
            .iter()
            .any(|c| c.starts_with("__Host-0x1_migration=;")),
        "{cleared:?}"
    );
    assert_eq!(bindings().await, 1);

    // The legacy proof was revoked with the attachment; nothing repeats.
    let revoked: Option<i64> =
        sqlx::query_scalar("SELECT revoked_at FROM native_sessions WHERE token_hash = ?")
            .bind(&native_hash)
            .fetch_one(&database)
            .await
            .unwrap();
    assert!(revoked.is_some());
    let (status, _, _) = send(&site, confirm(&all, true)).await;
    assert_ne!(status, StatusCode::OK);
    assert_eq!(bindings().await, 1);

    // An ordinary AIS sign-in now restores the attached profile.
    let (_, headers, _) = send(
        &site,
        Request::get("/api/v1/auth/aiaiaiai/start?return=/")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    let product_transaction = cookie_pair(&headers, "__Host-0x1_aiaiaiai");
    let back = issuer_sign_in(&fixture, &location(&headers)).await;
    let (status, headers, body) = send(
        &site,
        Request::get(path_and_query(&back))
            .header(header::COOKIE, &product_transaction)
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER, "{body}");
    let session = cookie_pair(&headers, PRODUCT_SESSION_COOKIE);
    let (status, _, body) = send(
        &site,
        Request::get("/api/v1/product/session")
            .header(header::COOKIE, &session)
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let profile: serde_json::Value = serde_json::from_str(&body).unwrap();
    let bound: String = sqlx::query_scalar(
        "SELECT b.profile_id FROM legacy_bond_bindings b \
         JOIN legacy_bond_keys k ON k.bond_id = b.bond_id WHERE k.legacy_pub_dress = '0x0sky'",
    )
    .fetch_one(&database)
    .await
    .unwrap();
    assert_eq!(profile["profile"]["profile_id"], bound.as_str());
}

/// With migration off, the routes answer "not enabled" and the callback is
/// the ordinary one even if a stale migration cookie is presented.
#[tokio::test]
async fn migration_routes_are_closed_unless_enabled() {
    use crate::{
        product_sign_in::ProductSignIn,
        public_info::{PublicInfoRepository, PublicInfoService},
    };
    let fixture = fixture().await;
    let service = PublicInfoService::new(
        SignInFlow::new(fixture.client.clone(), native_auth().secret_digester()),
        PublicInfoRepository::connect(&fixture.url).await.unwrap(),
    )
    .unwrap();
    let site = crate::product_sign_in::router(Some(ProductSignIn::new(service, &native_auth())));
    for uri in [
        "/api/v1/auth/aiaiaiai/migrate/start",
        "/api/v1/auth/aiaiaiai/migrate/confirm",
    ] {
        let request = Request::post(uri)
            .header("x-0x1-csrf", "1")
            .header(
                header::COOKIE,
                "__Host-0x1_session=x; __Host-0x1_migration=y",
            )
            .body(Body::empty())
            .unwrap();
        let (status, _, body) = send(&site, request).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{uri}: {body}");
        assert!(body.contains("migration_not_enabled"), "{body}");
    }
    let (_, _, body) = send(
        &site,
        Request::get("/api/v1/auth/aiaiaiai/config")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert!(body.contains("\"legacy_migration\":false"), "{body}");
    let database = sqlx::SqlitePool::connect(&fixture.url).await.unwrap();
    let installed: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sqlite_master WHERE name = 'legacy_bond_bindings'",
    )
    .fetch_one(&database)
    .await
    .unwrap();
    assert_eq!(
        installed, 0,
        "the migration store is not installed by default"
    );
}

/// A site whose own database (like production's 0x1 store) holds `legacy` and
/// product tables, signing people in through the fixture's issuer.
async fn provisioning_site(
    fixture: &Fixture,
    url: &str,
) -> (Router, crate::ProductBondAuth, sqlx::SqlitePool) {
    use crate::{
        product_sign_in::ProductSignIn,
        public_info::{LegacyBondMigrationRepository, PublicInfoRepository, PublicInfoService},
    };
    let _legacy = IdentityRepository::connect(url)
        .await
        .expect("0x1 legacy tables");
    let product = PublicInfoRepository::connect(url).await.expect("product");
    let service = PublicInfoService::new(
        SignInFlow::new(fixture.client.clone(), native_auth().secret_digester()),
        product.clone(),
    )
    .expect("0x1 client");
    let store = LegacyBondMigrationRepository::prepare(product.clone())
        .await
        .expect("one store");
    let bonds = crate::ProductBondAuth::new(store, product, native_auth().secret_digester());
    let site = crate::product_sign_in::router_with_bonds(
        Some(ProductSignIn::new(service, &native_auth())),
        None,
        Some(bonds.clone()),
    );
    let pool = sqlx::SqlitePool::connect(url).await.expect("pool");
    (site, bonds, pool)
}

async fn first_sign_in(site: &Router, fixture: &Fixture) -> (StatusCode, axum::http::HeaderMap) {
    let (_, headers, _) = send(
        site,
        Request::get("/api/v1/auth/aiaiaiai/start?return=/")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    let transaction = cookie_pair(&headers, "__Host-0x1_aiaiaiai");
    let back = issuer_sign_in(fixture, &location(&headers)).await;
    let (status, headers, _) = send(
        site,
        Request::get(path_and_query(&back))
            .header(header::COOKIE, &transaction)
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    (status, headers)
}

/// A person new to 0x1 signs in through the issuer and gets a Bond at the
/// address AIS assigned; the same sign-in again changes nothing.
#[tokio::test]
async fn a_first_sign_in_through_the_issuer_creates_the_bond_and_a_working_session() {
    use crate::product_sign_in::PRODUCT_SESSION_COOKIE;
    let fixture = fixture().await;
    let other = tempfile::NamedTempFile::new().expect("0x1 database");
    let url = format!("sqlite://{}", other.path().display());
    let (site, bonds, pool) = provisioning_site(&fixture, &url).await;

    let (status, headers) = first_sign_in(&site, &fixture).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    assert_eq!(headers.get(header::LOCATION).unwrap(), "/");
    let session = cookie_pair(&headers, PRODUCT_SESSION_COOKIE);

    let kind: String =
        sqlx::query_scalar("SELECT identity_kind FROM identities WHERE pub_dress = '0x0sky'")
            .fetch_one(&pool)
            .await
            .expect("the Bond now exists in 0x1");
    assert_eq!(kind, "human");
    let bound: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM legacy_bond_bindings")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(bound, 1);

    // The session acts for the new Bond on the routes that accept it.
    let api = crate::api::router_with_product_bonds(
        IdentityRepository::connect(&url).await.unwrap(),
        crate::provider_link::ProviderLinkRepository::connect(&url)
            .await
            .unwrap(),
        crate::TelegramInitDataVerifier::new("123:test-token".to_owned(), 300),
        None,
        native_auth(),
        Some(bonds),
    );
    let (status, body) = {
        let (status, _, body) = send(
            &api,
            Request::get("/api/v1/identity/special-items")
                .header(header::COOKIE, &session)
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        (status, body)
    };
    assert_eq!(status, StatusCode::OK, "{body}");

    // Signing in again is a no-op for the Bond.
    let (status, _) = first_sign_in(&site, &fixture).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let identities: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM identities WHERE identity_kind = 'human'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(identities, 1);
}

/// An address that already has a Bond is never linked by name: the person
/// gets a coded error and no session.
#[tokio::test]
async fn a_first_sign_in_for_an_address_that_already_has_a_bond_gets_no_session() {
    use crate::product_sign_in::PRODUCT_SESSION_COOKIE;
    let fixture = fixture().await;
    // The 0x1 store is the fixture's own database, where Bond 0x0sky already
    // exists and is not attached to this AIS profile.
    let (site, _bonds, pool) = provisioning_site(&fixture, &fixture.url).await;
    let (status, headers) = first_sign_in(&site, &fixture).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    assert_eq!(
        headers.get(header::LOCATION).unwrap(),
        "/?auth_error=bond_address_taken"
    );
    assert!(
        !headers
            .get_all(header::SET_COOKIE)
            .iter()
            .filter_map(|value| value.to_str().ok())
            .any(
                |cookie| cookie.starts_with(&format!("{PRODUCT_SESSION_COOKIE}="))
                    && !cookie.starts_with(&format!("{PRODUCT_SESSION_COOKIE}=;"))
            ),
        "no session is opened"
    );
    let bound: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM legacy_bond_bindings")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(bound, 0, "nothing was attached by name");
}

#[path = "product_activation_tests.rs"]
mod product_activation;

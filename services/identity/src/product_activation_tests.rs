// © 2026 aiaiaiai · aiaiaiai.org
// SPDX-License-Identifier: MPL-2.0

//! The client activation routes, end to end: two browsers sign in to the
//! same Bond through the in-process issuer, and every route runs against
//! Core's store. Core decides each state; these tests check that the host
//! carries the cookie, CSRF, bodies and answers through unchanged.

use nilxone_api::activation::{SYNC_PART_BYTES, sync_digest};
use serde_json::Value;

use super::*;
use crate::{
    product_sign_in::{PRODUCT_SESSION_COOKIE, ProductSignIn},
    public_info::{PublicInfoRepository, PublicInfoService},
};

const IPHONE: &str = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Telegram";
const MAC: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Version/18.0 Safari/605.1.15";

async fn product_site(fixture: &Fixture) -> Router {
    product_site_with(fixture, None).await
}

async fn product_site_with(
    fixture: &Fixture,
    place: Option<crate::product_sign_in::PlaceHeaders>,
) -> Router {
    let product = PublicInfoRepository::connect(&fixture.url)
        .await
        .expect("product repository");
    let service = PublicInfoService::new(
        SignInFlow::new(fixture.client.clone(), native_auth().secret_digester()),
        product,
    )
    .expect("0x1 client");
    crate::product_sign_in::router(Some(
        ProductSignIn::new(service, &native_auth()).with_place_headers(place),
    ))
}

/// Signs `0x0sky` in on a browser with `user_agent`, presenting `previous`
/// as the product cookie it already holds; returns the new cookie pair.
async fn product_sign_in(
    fixture: &Fixture,
    site: &Router,
    user_agent: &str,
    previous: Option<&str>,
) -> String {
    product_sign_in_from(fixture, site, user_agent, previous, &[]).await
}

/// [`product_sign_in`] with the edge's headers on the callback.
async fn product_sign_in_from(
    fixture: &Fixture,
    site: &Router,
    user_agent: &str,
    previous: Option<&str>,
    edge: &[(&str, &str)],
) -> String {
    let start = Request::get("/api/v1/auth/aiaiaiai/start?return=/")
        .body(Body::empty())
        .unwrap();
    let (_, headers, _) = send(site, start).await;
    let transaction_cookie = cookie_pair(&headers, "__Host-0x1_aiaiaiai");
    let to_issuer = location(&headers);
    let (_, page_headers, html) = send(&fixture.issuer, get(&path_and_query(&to_issuer))).await;
    let browser = cookie_pair(&page_headers, BROWSER_COOKIE);
    let (status, headers, _) = send(
        &fixture.issuer,
        post_form(
            "/authorize",
            &browser,
            &[
                ("request", &hidden_request(&html)),
                ("step", "sign_in"),
                ("pub_dress", "0x0sky"),
                ("password", PASSWORD),
            ],
        ),
    )
    .await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    let cookies = match previous {
        Some(previous) => format!("{transaction_cookie}; {previous}"),
        None => transaction_cookie,
    };
    let mut callback = Request::get(path_and_query(&location(&headers)))
        .header(header::COOKIE, cookies)
        .header(header::USER_AGENT, user_agent);
    for (name, value) in edge {
        callback = callback.header(*name, *value);
    }
    let callback = callback.body(Body::empty()).unwrap();
    let (status, headers, body) = send(site, callback).await;
    assert_eq!(status, StatusCode::SEE_OTHER, "{body}");
    cookie_pair(&headers, PRODUCT_SESSION_COOKIE)
}

fn activation(
    method: &str,
    uri: &str,
    cookie: Option<&str>,
    csrf: bool,
    body: Body,
) -> Request<Body> {
    let mut request = Request::builder().method(method).uri(uri);
    if let Some(cookie) = cookie {
        request = request.header(header::COOKIE, cookie);
    }
    if csrf {
        request = request.header("x-0x1-csrf", "1");
    }
    request.body(body).unwrap()
}

async fn state_of(site: &Router, cookie: &str) -> Value {
    let (status, headers, body) = send(
        site,
        activation(
            "GET",
            "/api/v1/session/activation",
            Some(cookie),
            false,
            Body::empty(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(headers.get(header::CACHE_CONTROL).unwrap(), "no-store");
    serde_json::from_str(&body).unwrap()
}

async fn step(site: &Router, cookie: &str, uri: &str) -> (StatusCode, Value) {
    let (status, _, body) = send(
        site,
        activation("POST", uri, Some(cookie), true, Body::empty()),
    )
    .await;
    (status, serde_json::from_str(&body).unwrap())
}

fn error_code(body: &str) -> String {
    let value: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    value["error"]["code"]
        .as_str()
        .unwrap_or_default()
        .to_owned()
}

async fn publish(site: &Router, cookie: &str) -> (StatusCode, String) {
    let request = Request::post("/api/v1/product/experience")
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::COOKIE, cookie)
        .header("x-0x1-csrf", "1")
        .body(Body::from(r#"{"bond_xp":1,"avaia_xp":1}"#))
        .unwrap();
    let (status, _, body) = send(site, request).await;
    (status, error_code(&body))
}

#[tokio::test]
async fn signing_in_again_on_the_active_client_keeps_it_active() {
    let fixture = fixture().await;
    let site = product_site(&fixture).await;
    let first = product_sign_in(&fixture, &site, IPHONE, None).await;
    let state = state_of(&site, &first).await;
    assert_eq!(state["state"], "authenticated_active");
    assert_eq!(state["client_label"], "Web — Telegram (iOS)");

    let again = product_sign_in(&fixture, &site, IPHONE, Some(&first)).await;
    assert_ne!(again, first);
    let state = state_of(&site, &again).await;
    assert_eq!(state["state"], "authenticated_active", "{state}");
    assert_eq!(state["may_act"], true);

    let (status, _, body) = send(
        &site,
        activation(
            "GET",
            "/api/v1/session/activation",
            Some(&first),
            false,
            Body::empty(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(error_code(&body), "provider_authentication_required");
}

#[tokio::test]
async fn every_route_needs_the_session_and_every_write_needs_csrf() {
    let fixture = fixture().await;
    let site = product_site(&fixture).await;
    let session = product_sign_in(&fixture, &site, IPHONE, None).await;
    let id = "0".repeat(32);
    let writes = [
        ("POST", "/api/v1/session/activation/requests".to_owned()),
        (
            "POST",
            format!("/api/v1/session/activation/requests/{id}/cancel"),
        ),
        (
            "POST",
            format!("/api/v1/session/activation/requests/{id}/approve"),
        ),
        (
            "POST",
            format!("/api/v1/session/activation/requests/{id}/decline"),
        ),
        (
            "PUT",
            format!("/api/v1/session/activation/requests/{id}/sync?offset=0&total_bytes=0"),
        ),
    ];
    for (method, uri) in &writes {
        let (status, _, body) = send(
            &site,
            activation(method, uri, Some(&session), false, Body::empty()),
        )
        .await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{method} {uri}");
        assert_eq!(error_code(&body), "csrf_protection_required");
        let (status, _, body) =
            send(&site, activation(method, uri, None, true, Body::empty())).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{method} {uri}");
        assert_eq!(error_code(&body), "provider_authentication_required");
    }
    let complete = format!("/api/v1/session/activation/requests/{id}/complete");
    let digest = Body::from(format!(r#"{{"digest":"{}"}}"#, sync_digest(b"")));
    let request = Request::post(&complete)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::COOKIE, &session)
        .body(digest)
        .unwrap();
    let (status, _, _) = send(&site, request).await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    for uri in [
        "/api/v1/session/activation".to_owned(),
        format!("/api/v1/session/activation/requests/{id}/sync?offset=0"),
    ] {
        let (status, _, body) =
            send(&site, activation("GET", &uri, None, false, Body::empty())).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{uri}");
        assert_eq!(error_code(&body), "provider_authentication_required");
    }

    // The active client has nothing to ask for; Core refuses, the host carries it.
    let (status, value) = step(&site, &session, "/api/v1/session/activation/requests").await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(value["error"]["code"], "already_active");
    let (status, value) = step(
        &site,
        &session,
        &format!("/api/v1/session/activation/requests/{id}/approve"),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(value["error"]["code"], "activation_request_not_found");
}

/// Opens a session of `0x0sky` on the native device `device`, as a native
/// client will once one exists. No host route opens one: Core names the
/// device, and the routes below serve that session through its cookie like
/// any other. Returns the cookie pair.
async fn native_sign_in(fixture: &Fixture, owner_cookie: &str, device: &str) -> String {
    let digest = |token: &str| -> String {
        native_auth()
            .secret_digester()
            .digest(crate::product_sign_in::PRODUCT_SESSION_DOMAIN, token)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect()
    };
    let product = PublicInfoRepository::connect(&fixture.url)
        .await
        .expect("product repository");
    let now = crate::browser_web_auth::now_unix_seconds().unwrap();
    let held = owner_cookie
        .strip_prefix(&format!("{PRODUCT_SESSION_COOKIE}="))
        .expect("product cookie");
    let owner = product
        .restore_session(&digest(held), now)
        .await
        .unwrap()
        .expect("signed-in owner");
    let token = format!("native-{device}-{now}");
    product
        .open_session_on_device(
            &owner,
            &digest(&token),
            device,
            "Desktop · native",
            "",
            None,
            now,
            now + 3600,
        )
        .await
        .expect("native session");
    format!("{PRODUCT_SESSION_COOKIE}={token}")
}

const NATIVE: &str = "native:desk-1";

/// Moves `0x0sky`'s active key to [`NATIVE`]: the native session asks and
/// the hosted `phone` agrees, which is the switch. Returns the native cookie.
async fn native_takes_the_key(fixture: &Fixture, site: &Router, phone: &str) -> String {
    let desk = native_sign_in(fixture, phone, NATIVE).await;
    let asking = state_of(site, &desk).await;
    assert_eq!(asking["state"], "activation_pending", "{asking}");
    let id = asking["request"]["id"].as_str().unwrap().to_owned();
    let (status, value) = step(
        site,
        phone,
        &format!("/api/v1/session/activation/requests/{id}/approve"),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{value}");
    assert_eq!(state_of(site, &desk).await["state"], "authenticated_active");
    desk
}

async fn approve_browser(site: &Router, phone: &str, mac: &str) {
    let pending = state_of(site, mac).await;
    assert_eq!(pending["state"], "activation_pending");
    assert_eq!(pending["may_act"], false);
    assert_eq!(publish(site, mac).await.0, StatusCode::FORBIDDEN);
    let id = pending["request"]["id"].as_str().unwrap();
    let (status, value) = step(
        site,
        phone,
        &format!("/api/v1/session/activation/requests/{id}/approve"),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{value}");
    assert_eq!(value["active"], true);
}

#[tokio::test]
async fn browsers_are_active_together_after_approval() {
    let fixture = fixture().await;
    let site = product_site(&fixture).await;
    let phone = product_sign_in(&fixture, &site, IPHONE, None).await;
    let mac = product_sign_in(&fixture, &site, MAC, None).await;
    approve_browser(&site, &phone, &mac).await;
    for cookie in [&phone, &mac] {
        let state = state_of(&site, cookie).await;
        assert_eq!(state["state"], "authenticated_active", "{state}");
        assert_eq!(state["may_act"], true);
        assert!(state["request"].is_null(), "{state}");
        assert_eq!(publish(&site, cookie).await.0, StatusCode::OK);
    }
}

#[tokio::test]
async fn a_hosted_agreement_is_the_switch_to_a_native_device() {
    let fixture = fixture().await;
    let site = product_site(&fixture).await;
    let phone = product_sign_in(&fixture, &site, IPHONE, None).await;
    let mac = product_sign_in(&fixture, &site, MAC, None).await;
    approve_browser(&site, &phone, &mac).await;
    let desk = native_sign_in(&fixture, &phone, NATIVE).await;

    let state = state_of(&site, &desk).await;
    assert_eq!(state["state"], "activation_pending", "{state}");
    assert_eq!(state["may_act"], false);
    assert_eq!(
        publish(&site, &desk).await,
        (StatusCode::FORBIDDEN, "session_inactive".to_owned())
    );
    let asked = state["request"]["id"].as_str().unwrap().to_owned();

    // Asking again resumes that same request.
    let (status, value) = step(&site, &desk, "/api/v1/session/activation/requests").await;
    assert_eq!(status, StatusCode::CREATED, "{value}");
    assert_eq!(value["request"]["id"], asked.as_str());

    // Every hosted session is asked, and either one's agreement is the switch.
    for cookie in [&phone, &mac] {
        assert_eq!(state_of(&site, cookie).await["state"], "approval_requested");
    }
    let (status, value) = step(
        &site,
        &mac,
        &format!("/api/v1/session/activation/requests/{asked}/approve"),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{value}");
    assert_eq!(
        state_of(&site, &desk).await["state"],
        "authenticated_active"
    );
    assert_eq!(publish(&site, &desk).await.0, StatusCode::OK);
    for cookie in [&phone, &mac] {
        assert_eq!(state_of(&site, cookie).await["state"], "active_elsewhere");
        assert_eq!(
            publish(&site, cookie).await,
            (StatusCode::FORBIDDEN, "session_inactive".to_owned())
        );
    }
}

#[tokio::test]
async fn the_hosted_client_comes_back_only_after_a_completed_sync() {
    let fixture = fixture().await;
    let site = product_site(&fixture).await;
    let phone = product_sign_in(&fixture, &site, IPHONE, None).await;
    let desk = native_takes_the_key(&fixture, &site, &phone).await;
    let desk_label = "Desktop · native";

    // A browser sign-in while the native device holds the key asks it.
    let mac = product_sign_in(&fixture, &site, MAC, None).await;
    let state = state_of(&site, &mac).await;
    assert_eq!(state["state"], "activation_pending", "{state}");
    assert_eq!(state["may_act"], false);
    assert_eq!(state["active_client_label"], desk_label);
    assert_eq!(
        publish(&site, &mac).await,
        (StatusCode::FORBIDDEN, "session_inactive".to_owned())
    );
    let id = state["request"]["id"].as_str().unwrap().to_owned();
    let requests = format!("/api/v1/session/activation/requests/{id}");

    assert_eq!(state_of(&site, &desk).await["state"], "approval_requested");
    let (status, value) = step(&site, &desk, &format!("{requests}/approve")).await;
    assert_eq!(status, StatusCode::OK, "{value}");
    assert_eq!(value["state"], "upload_required");
    assert_eq!(value["may_act"], false);
    assert_eq!(
        publish(&site, &desk).await,
        (StatusCode::CONFLICT, "activation_frozen".to_owned())
    );

    // Two parts: the first is a whole SYNC_PART_BYTES, far over the 1 KiB the
    // other product routes accept.
    let part = usize::try_from(SYNC_PART_BYTES).unwrap();
    let payload: Vec<u8> = (0..part + 1000).map(|index| (index % 251) as u8).collect();
    let total = payload.len();
    let upload = |offset: usize, bytes: Vec<u8>| {
        Request::put(format!(
            "{requests}/sync?offset={offset}&total_bytes={total}"
        ))
        .header(header::CONTENT_TYPE, "application/octet-stream")
        .header(header::COOKIE, &desk)
        .header("x-0x1-csrf", "1")
        .body(Body::from(bytes))
        .unwrap()
    };
    let (status, _, body) = send(&site, upload(0, vec![0; part + 1])).await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE, "{body}");
    let (status, _, body) = send(&site, upload(0, payload[..1000].to_vec())).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(error_code(&body), "sync_out_of_order");
    let (status, _, body) = send(&site, upload(0, payload[..part].to_vec())).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (status, _, body) = send(&site, upload(part, payload[part..].to_vec())).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let value: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(value["state"], "handoff_syncing");

    let state = state_of(&site, &mac).await;
    assert_eq!(state["state"], "activation_syncing");
    assert_eq!(state["request"]["progress"]["total_bytes"], total);

    let mut fetched = Vec::new();
    for offset in [0, part] {
        let response = site
            .clone()
            .oneshot(activation(
                "GET",
                &format!("{requests}/sync?offset={offset}"),
                Some(&mac),
                false,
                Body::empty(),
            ))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            response.headers().get(header::CONTENT_TYPE).unwrap(),
            "application/octet-stream"
        );
        assert_eq!(
            response.headers().get(header::CACHE_CONTROL).unwrap(),
            "no-store"
        );
        fetched.extend_from_slice(&to_bytes(response.into_body(), part).await.unwrap());
    }
    assert_eq!(fetched, payload);

    let complete = |digest: &str| {
        Request::post(format!("{requests}/complete"))
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::COOKIE, &mac)
            .header("x-0x1-csrf", "1")
            .body(Body::from(format!(r#"{{"digest":"{digest}"}}"#)))
            .unwrap()
    };
    let (status, _, body) = send(&site, complete("not-a-digest")).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(error_code(&body), "invalid_sync_digest");
    assert_eq!(state_of(&site, &desk).await["state"], "handoff_syncing");

    let (status, _, body) = send(&site, complete(&sync_digest(&fetched))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let value: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(value["state"], "authenticated_active");
    assert_eq!(value["may_act"], true);

    // The native transfer admits only its requester.
    assert_eq!(state_of(&site, &desk).await["state"], "active_elsewhere");
    assert_eq!(
        publish(&site, &desk).await,
        (StatusCode::FORBIDDEN, "session_inactive".to_owned())
    );
    assert_eq!(state_of(&site, &mac).await["state"], "authenticated_active");
    assert_eq!(publish(&site, &mac).await.0, StatusCode::OK);
    assert_eq!(publish(&site, &phone).await.0, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn the_native_device_parks_before_it_signs_out_and_its_next_session_applies_it() {
    let fixture = fixture().await;
    let site = product_site(&fixture).await;
    let phone = product_sign_in(&fixture, &site, IPHONE, None).await;
    let desk = native_takes_the_key(&fixture, &site, &phone).await;
    let data = vec![7_u8; SYNC_PART_BYTES as usize + 10];
    let total = data.len();
    // A hosted session keeps no device state, so it has nothing to park.
    let (status, _, body) = send(
        &site,
        activation(
            "PUT",
            &format!("/api/v1/session/parked?offset=0&total_bytes={total}"),
            Some(&phone),
            true,
            Body::from(data[..SYNC_PART_BYTES as usize].to_vec()),
        ),
    )
    .await;
    assert!(status.is_client_error(), "{status} {body}");
    // Parking writes, so it needs CSRF like every write.
    let (status, _, body) = send(
        &site,
        activation(
            "PUT",
            &format!("/api/v1/session/parked?offset=0&total_bytes={total}"),
            Some(&desk),
            false,
            Body::from(data[..SYNC_PART_BYTES as usize].to_vec()),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
    let mut parked = Value::Null;
    for offset in [0, SYNC_PART_BYTES as usize] {
        let end = (offset + SYNC_PART_BYTES as usize).min(total);
        let (status, _, body) = send(
            &site,
            activation(
                "PUT",
                &format!("/api/v1/session/parked?offset={offset}&total_bytes={total}"),
                Some(&desk),
                true,
                Body::from(data[offset..end].to_vec()),
            ),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        parked = serde_json::from_str::<Value>(&body).unwrap()["parked"].clone();
    }
    assert_eq!(parked["total_bytes"], total);
    assert_eq!(parked["digest"], sync_digest(&data));

    let (status, _, _) = send(
        &site,
        activation(
            "POST",
            "/api/v1/product/session/sign-out",
            Some(&desk),
            true,
            Body::empty(),
        ),
    )
    .await;
    assert!(status.is_success() || status.is_redirection(), "{status}");

    // The key stays on the device, so its next session is active and finds
    // the parked data.
    let again = native_sign_in(&fixture, &phone, NATIVE).await;
    let state = state_of(&site, &again).await;
    assert_eq!(state["state"], "authenticated_active", "{state}");
    assert_eq!(state["parked"], parked);
    let mut fetched = Vec::new();
    for offset in [0, SYNC_PART_BYTES as usize] {
        let request = activation(
            "GET",
            &format!("/api/v1/session/parked?offset={offset}"),
            Some(&again),
            false,
            Body::empty(),
        );
        let response = site.clone().oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            response.headers().get(header::CACHE_CONTROL).unwrap(),
            "no-store"
        );
        fetched.extend(
            axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap(),
        );
    }
    assert_eq!(fetched, data);
    let ack = |digest: String| {
        let mut request = activation(
            "POST",
            "/api/v1/session/parked/ack",
            Some(&again),
            true,
            Body::from(format!(r#"{{"digest":"{digest}"}}"#)),
        );
        request.headers_mut().insert(
            header::CONTENT_TYPE,
            header::HeaderValue::from_static("application/json"),
        );
        request
    };
    let (status, _, body) = send(&site, ack("0".repeat(64))).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(error_code(&body), "sync_incomplete");
    let (status, _, body) = send(&site, ack(sync_digest(&data))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(serde_json::from_str::<Value>(&body).unwrap()["parked"].is_null());
    let (status, _, body) = send(
        &site,
        activation(
            "GET",
            "/api/v1/session/parked?offset=0",
            Some(&again),
            false,
            Body::empty(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(error_code(&body), "parked_data_not_found");
}

#[tokio::test]
async fn a_sign_in_elsewhere_names_where_it_came_from_by_the_configured_edge() {
    let fixture = fixture().await;
    let edge = crate::product_sign_in::PlaceHeaders::parse("cf-ipcity, cf-ipcountry");
    let site = product_site_with(&fixture, edge).await;
    let phone = product_sign_in(&fixture, &site, IPHONE, None).await;
    let desk = native_takes_the_key(&fixture, &site, &phone).await;
    product_sign_in_from(
        &fixture,
        &site,
        MAC,
        None,
        &[("cf-ipcity", "Kyiv"), ("cf-ipcountry", "UA")],
    )
    .await;
    let asked = state_of(&site, &desk).await;
    assert_eq!(asked["state"], "approval_requested");
    assert_eq!(asked["request"]["to_label"], "Web — Safari (macOS)");
    assert_eq!(asked["request"]["to_place"], "Kyiv, UA");
    // A percent-encoded city and an unknown country.
    product_sign_in_from(
        &fixture,
        &site,
        MAC,
        None,
        &[("cf-ipcity", "Bila%20Tserkva"), ("cf-ipcountry", "XX")],
    )
    .await;
    assert_eq!(
        state_of(&site, &desk).await["request"]["to_place"],
        "Bila Tserkva"
    );
    // A place Core would not take is dropped; the sign-in still opens.
    let long = "x".repeat(40);
    let tablet = product_sign_in_from(
        &fixture,
        &site,
        MAC,
        None,
        &[("cf-ipcity", &long), ("cf-ipcountry", &long)],
    )
    .await;
    assert_eq!(
        state_of(&site, &tablet).await["state"],
        "activation_pending"
    );
    assert_eq!(
        state_of(&site, &desk).await["request"]["to_place"],
        "місто невідоме"
    );
}

#[tokio::test]
async fn without_a_configured_edge_no_header_names_a_place() {
    let fixture = fixture().await;
    let site = product_site(&fixture).await;
    let phone = product_sign_in(&fixture, &site, IPHONE, None).await;
    let desk = native_takes_the_key(&fixture, &site, &phone).await;
    product_sign_in_from(
        &fixture,
        &site,
        MAC,
        None,
        &[("cf-ipcity", "Kyiv"), ("cf-ipcountry", "UA")],
    )
    .await;
    let asked = state_of(&site, &desk).await;
    assert_eq!(asked["state"], "approval_requested");
    assert_eq!(asked["request"]["to_place"], "місто невідоме");
}

#[tokio::test]
async fn dismissing_a_missed_attempt_needs_the_session_and_csrf() {
    let fixture = fixture().await;
    let site = product_site(&fixture).await;
    let phone = product_sign_in(&fixture, &site, IPHONE, None).await;
    let path = format!(
        "/api/v1/session/activation/missed/{}/dismiss",
        "0".repeat(32)
    );
    let (status, _, body) = send(
        &site,
        activation("POST", &path, Some(&phone), false, Body::empty()),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(error_code(&body), "csrf_protection_required");
    let (status, value) = step(&site, &phone, &path).await;
    assert_eq!(status, StatusCode::OK, "{value}");
    assert!(value.get("missed_attempt").is_none());
    let (status, _, body) = send(
        &site,
        activation(
            "POST",
            "/api/v1/session/activation/missed/nope/dismiss",
            Some(&phone),
            true,
            Body::empty(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(error_code(&body), "activation_request_not_found");
}

fn security_event(subject: &str, jti: &str) -> String {
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use ed25519_dalek::Signer as _;
    let key = ed25519_dalek::SigningKey::from_bytes(&[3_u8; 32]);
    let now = crate::browser_web_auth::now_unix_seconds().unwrap();
    let header = serde_json::json!({ "alg": "EdDSA", "typ": "secevent+jwt" });
    let claims = serde_json::json!({
        "iss": ORIGIN, "aud": "0x1", "iat": now, "jti": jti, "sub": subject,
        "events": { nilxone_api::security_events::PASSWORD_CHANGED: {} },
    });
    let signed = format!(
        "{}.{}",
        URL_SAFE_NO_PAD.encode(header.to_string()),
        URL_SAFE_NO_PAD.encode(claims.to_string())
    );
    let signature = key.sign(signed.as_bytes());
    format!("{signed}.{}", URL_SAFE_NO_PAD.encode(signature.to_bytes()))
}

async fn deliver(site: &Router, token: &str) -> (StatusCode, String) {
    let request = Request::post(nilxone_api::security_events::EVENTS_PATH)
        .header(header::CONTENT_TYPE, "application/secevent+jwt")
        .body(Body::from(token.to_owned()))
        .unwrap();
    let (status, _, body) = send(site, request).await;
    (status, body)
}

#[tokio::test]
async fn a_password_change_from_ais_signs_the_bond_out_everywhere() {
    let fixture = fixture().await;
    let site = product_site(&fixture).await;
    let phone = product_sign_in(&fixture, &site, IPHONE, None).await;
    let mac = product_sign_in(&fixture, &site, MAC, None).await;
    let pool = sqlx::SqlitePool::connect(&fixture.url).await.unwrap();
    let subject: String = sqlx::query_scalar("SELECT DISTINCT subject FROM product_sessions")
        .fetch_one(&pool)
        .await
        .unwrap();

    // Anything that does not verify changes nothing.
    let (status, body) = deliver(&site, "not.a.token").await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    let (status, _) = deliver(&site, &security_event("someone-else", "evt-0")).await;
    assert_eq!(status, StatusCode::ACCEPTED, "another subject is a no-op");
    assert_eq!(state_of(&site, &phone).await["active"], true);

    let (status, body) = deliver(&site, &security_event(&subject, "evt-1")).await;
    assert_eq!(status, StatusCode::ACCEPTED, "{body}");
    for cookie in [&phone, &mac] {
        let (status, _, body) = send(
            &site,
            activation(
                "GET",
                "/api/v1/session/activation",
                Some(cookie),
                false,
                Body::empty(),
            ),
        )
        .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        assert_eq!(error_code(&body), "provider_authentication_required");
    }
    // The next sign-in is the active client; the same event again is a no-op.
    let fresh = product_sign_in(&fixture, &site, MAC, None).await;
    let (status, _) = deliver(&site, &security_event(&subject, "evt-1")).await;
    assert_eq!(status, StatusCode::ACCEPTED);
    assert_eq!(state_of(&site, &fresh).await["active"], true);
}

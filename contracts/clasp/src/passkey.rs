//! Checks a passkey signature (WebAuthn, P-256) over a 32-byte challenge. The browser only lets a passkey
//! sign on the site it was made for, so the site is not checked again here.
use soroban_sdk::{contracttype, Bytes, BytesN, Env};

/// What a browser hands back when somebody approves with their fingerprint, face or screen lock.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Assertion {
    pub authenticator_data: Bytes,
    pub client_data: Bytes,
    /// r and s, with s in the lower half.
    pub signature: BytesN<64>,
}

/// Every browser writes these two members first, in this order (WebAuthn, "limited verification algorithm").
const BEFORE: &[u8] = b"{\"type\":\"webauthn.get\",\"challenge\":\"";
const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const USER_PRESENT: u8 = 0x01;
const USER_VERIFIED: u8 = 0x04;

pub fn verify(env: &Env, key: &BytesN<65>, challenge: &BytesN<32>, a: &Assertion) {
    let start = BEFORE.len() as u32;
    assert!(
        a.client_data.len() > start + 44 && a.client_data.len() <= 1_024,
        "client data size"
    );
    assert!(
        a.client_data.slice(0..start) == Bytes::from_slice(env, BEFORE),
        "not a passkey approval"
    );
    let expected = Bytes::from_array(env, &base64url(&challenge.to_array()));
    assert!(
        a.client_data.slice(start..start + 43) == expected,
        "signed something else"
    );
    assert!(
        a.client_data.get(start + 43) == Some(b'"'),
        "signed something else"
    );

    // 32 bytes naming the site, then one byte of flags.
    assert!(
        a.authenticator_data.len() >= 37 && a.authenticator_data.len() <= 1_024,
        "authenticator data size"
    );
    let flags = a.authenticator_data.get(32).expect("flags");
    assert!(
        flags & USER_PRESENT != 0 && flags & USER_VERIFIED != 0,
        "nobody confirmed it"
    );

    let mut signed = a.authenticator_data.clone();
    signed.append(&env.crypto().sha256(&a.client_data).into());
    env.crypto()
        .secp256r1_verify(key, &env.crypto().sha256(&signed), &a.signature);
}

/// 32 bytes as 43 characters, without padding.
fn base64url(bytes: &[u8; 32]) -> [u8; 43] {
    let mut out = [0u8; 43];
    let (mut bits, mut held, mut n) = (0u32, 0u32, 0usize);
    for byte in bytes {
        bits = (bits << 8) | u32::from(*byte);
        held += 8;
        while held >= 6 {
            held -= 6;
            out[n] = ALPHABET[((bits >> held) & 63) as usize];
            n += 1;
        }
    }
    out[n] = ALPHABET[((bits << (6 - held)) & 63) as usize];
    out
}

#[cfg(test)]
pub(crate) fn encode(bytes: &[u8; 32]) -> std::string::String {
    std::string::String::from_utf8(base64url(bytes).to_vec()).unwrap()
}

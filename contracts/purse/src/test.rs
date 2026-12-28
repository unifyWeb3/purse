use crate::{
    claim_message, divergence_bps, usd_cents_to_stroops, Entry, EntryDestination, EntryStatus,
    NewEntry, PayOutcome, PayoutProof, Purse, PurseClient, RateProof, RateQuote, Receipt, Refusal,
    RefusalReason, Run, RunStatus,
};
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    contract, contracterror, contractimpl, symbol_short,
    testutils::{
        storage::Persistent as _, Address as _, Deployer as _, EnvTestConfig, Events, Ledger,
        MockAuth, MockAuthInvoke,
    },
    token, vec, Address, Bytes, BytesN, Env, IntoVal, String, Symbol, Val, Vec, U256,
};

const NOW: u64 = 1_700_000_000;
const REFLECTOR_PRICE: i128 = 100_000_000_000_000;
const REDSTONE_PRICE_8DP: i128 = 100_000_000;
const FUNDING: i128 = 1_000_000_000_000_000;

const CLAIM_SEED: [u8; 32] = [7u8; 32];
const FIXED_DESTINATION: &str = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
const FIXED_PUBKEY_HEX: &str = "ea4a6c63e29c520abef5507b132ec5f9954776aebebe7b92421eea691446d22c";
const FIXED_SIGNATURE_HEX: &str = "f7af455d29e04a6af32e5cac577163fe639ca100fdffd36532989b7de05cad31ff2ad926331e1b044fe6933c15d4484129436d347f1adbdd27c03eebef489d05";
const FIXED_MESSAGE_HEX: &str = "70757273652d636c61696d2d7631000000000000000100000002434337454b4948515033544e3443415251444e443643454f593255584c57574332583547485444354e4c41543742473547505a494f4d3346";

// ---------------------------------------------------------------------------
// Mock Reflector (SEP-40) and mock RedStone multi-feed adapter.
// ---------------------------------------------------------------------------

#[contract]
pub struct MockReflector;

#[contractimpl]
impl MockReflector {
    pub fn set(env: Env, price: i128, timestamp: u64, decimals: u32) {
        env.storage().instance().set(&0u32, &price);
        env.storage().instance().set(&1u32, &timestamp);
        env.storage().instance().set(&2u32, &decimals);
        env.storage().instance().set(&3u32, &0u32);
    }

    pub fn set_mode(env: Env, mode: u32) {
        env.storage().instance().set(&3u32, &mode);
    }

    pub fn lastprice(env: Env, asset: crate::ReflectorAsset) -> Option<crate::ReflectorPriceData> {
        let mode: u32 = env.storage().instance().get(&3u32).unwrap_or(0);
        if mode == 1 {
            panic!("mock reflector down");
        }
        if mode == 2 {
            return None;
        }
        match asset {
            crate::ReflectorAsset::Other(symbol) => {
                if symbol != Symbol::new(&env, "XLM") {
                    panic!("unexpected reflector asset");
                }
            }
            crate::ReflectorAsset::Stellar(_) => panic!("unexpected stellar asset"),
        }
        let price: i128 = env.storage().instance().get(&0u32).unwrap_or(0);
        let timestamp: u64 = env.storage().instance().get(&1u32).unwrap_or(0);
        Some(crate::ReflectorPriceData { price, timestamp })
    }

    pub fn decimals(env: Env) -> u32 {
        let mode: u32 = env.storage().instance().get(&3u32).unwrap_or(0);
        if mode == 3 {
            panic!("mock reflector decimals down");
        }
        env.storage().instance().get(&2u32).unwrap_or(0)
    }
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum MockRedstoneError {
    Stale = 1400,
}

#[contract]
pub struct MockRedstone;

#[contractimpl]
impl MockRedstone {
    pub fn set(env: Env, price: U256, package_timestamp: u64, write_timestamp: u64) {
        env.storage().instance().set(&0u32, &price);
        env.storage().instance().set(&1u32, &package_timestamp);
        env.storage().instance().set(&2u32, &write_timestamp);
        env.storage().instance().set(&3u32, &0u32);
    }

    pub fn set_mode(env: Env, mode: u32) {
        env.storage().instance().set(&3u32, &mode);
    }

    pub fn read_price_data_for_feed(
        env: Env,
        feed: String,
    ) -> Result<crate::RedstonePriceData, MockRedstoneError> {
        let mode: u32 = env.storage().instance().get(&3u32).unwrap_or(0);
        if mode == 1 {
            panic!("mock redstone down");
        }
        if mode == 2 {
            return Err(MockRedstoneError::Stale);
        }
        if feed != String::from_str(&env, "XLM") {
            panic!("unexpected redstone feed");
        }
        let price: U256 = env.storage().instance().get(&0u32).expect("price");
        let package_timestamp: u64 = env
            .storage()
            .instance()
            .get(&1u32)
            .expect("package timestamp");
        let write_timestamp: u64 = env
            .storage()
            .instance()
            .get(&2u32)
            .expect("write timestamp");
        Ok(crate::RedstonePriceData {
            package_timestamp,
            price,
            write_timestamp,
        })
    }
}

// ---------------------------------------------------------------------------
// Test fixture.
// ---------------------------------------------------------------------------

struct Ctx {
    env: Env,
    admin: Address,
    organizer: Address,
    wallet_a: Address,
    wallet_b: Address,
    muxed_base: Address,
    claim_pub: BytesN<32>,
    sac: Address,
    reflector: Address,
    redstone: Address,
    purse: Address,
}

impl Ctx {
    fn purse(&self) -> PurseClient<'_> {
        PurseClient::new(&self.env, &self.purse)
    }

    fn reflector(&self) -> MockReflectorClient<'_> {
        MockReflectorClient::new(&self.env, &self.reflector)
    }

    fn redstone(&self) -> MockRedstoneClient<'_> {
        MockRedstoneClient::new(&self.env, &self.redstone)
    }

    fn balance(&self, address: &Address) -> i128 {
        token::Client::new(&self.env, &self.sac).balance(address)
    }

    fn set_rate(
        &self,
        reflector_price: i128,
        reflector_ts: u64,
        redstone_price_8dp: i128,
        redstone_ts: u64,
    ) {
        self.reflector()
            .set(&reflector_price, &reflector_ts, &14u32);
        self.redstone().set(
            &U256::from_u128(&self.env, redstone_price_8dp as u128),
            &(redstone_ts * 1000),
            &(redstone_ts * 1000),
        );
    }

    fn set_redstone_raw(&self, price: U256, package_timestamp: u64, write_timestamp: u64) {
        self.redstone()
            .set(&price, &package_timestamp, &write_timestamp);
    }

    fn advance_to(&self, timestamp: u64) {
        self.env.ledger().set_timestamp(timestamp);
    }
}

fn setup() -> Ctx {
    setup_in(Env::default())
}

fn setup_in(env: Env) -> Ctx {
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);

    let admin = Address::generate(&env);
    let organizer = Address::generate(&env);
    let wallet_a = Address::generate(&env);
    let wallet_b = Address::generate(&env);
    let muxed_base = Address::generate(&env);

    let claim_key = SigningKey::from_bytes(&CLAIM_SEED);
    let claim_pub_bytes = claim_key.verifying_key().to_bytes();
    let claim_pub = BytesN::<32>::from_array(&env, &claim_pub_bytes);

    let sac_contract = env.register_stellar_asset_contract_v2(admin.clone());
    let sac = sac_contract.address();
    token::StellarAssetClient::new(&env, &sac).mint(&organizer, &FUNDING);

    let reflector = env.register(MockReflector, ());
    let redstone = env.register(MockRedstone, ());
    let purse = env.register(
        Purse,
        (
            admin.clone(),
            reflector.clone(),
            redstone.clone(),
            sac.clone(),
            1u64,
        ),
    );

    let ctx = Ctx {
        env,
        admin,
        organizer,
        wallet_a,
        wallet_b,
        muxed_base,
        claim_pub,
        sac,
        reflector,
        redstone,
        purse,
    };
    ctx.set_rate(REFLECTOR_PRICE, NOW, REDSTONE_PRICE_8DP, NOW);
    ctx
}

fn wallet_entry(env: &Env, label: &str, cents: i128, address: &Address) -> NewEntry {
    NewEntry {
        label: String::from_str(env, label),
        usd_cents: cents,
        destination: EntryDestination::Wallet(address.clone()),
        deadline: 0,
    }
}

fn muxed_entry(env: &Env, label: &str, cents: i128, base: &Address, id: u64) -> NewEntry {
    NewEntry {
        label: String::from_str(env, label),
        usd_cents: cents,
        destination: EntryDestination::Muxed(base.clone(), id),
        deadline: 0,
    }
}

fn claim_entry(
    env: &Env,
    label: &str,
    cents: i128,
    pubkey: &BytesN<32>,
    deadline: u64,
) -> NewEntry {
    NewEntry {
        label: String::from_str(env, label),
        usd_cents: cents,
        destination: EntryDestination::Claim(pubkey.clone()),
        deadline,
    }
}

fn create_wallet_run(ctx: &Ctx, cents: i128) -> u64 {
    let entries = vec![
        &ctx.env,
        wallet_entry(&ctx.env, "Alice", cents, &ctx.wallet_a),
    ];
    ctx.purse()
        .create_run(&ctx.organizer, &String::from_str(&ctx.env, "Run"), &entries)
}

fn create_claim_run(ctx: &Ctx, cents: i128, deadline: u64) -> u64 {
    let entries = vec![
        &ctx.env,
        claim_entry(&ctx.env, "Student", cents, &ctx.claim_pub, deadline),
    ];
    ctx.purse().create_run(
        &ctx.organizer,
        &String::from_str(&ctx.env, "Claims"),
        &entries,
    )
}

fn pay_one(ctx: &Ctx, run_id: u64) -> PayOutcome {
    ctx.purse().pay_run(&run_id, &vec![&ctx.env, 0u32])
}

fn pay_claim_run(ctx: &Ctx, run_id: u64) -> i128 {
    match pay_one(ctx, run_id) {
        PayOutcome::Paid(receipt) => receipt.paid_stroops,
        PayOutcome::Refused(_) => panic!("expected paid outcome"),
    }
}

fn expected_claim_message(
    _env: &Env,
    run_id: u64,
    entry_index: u32,
    destination: &Address,
) -> std::vec::Vec<u8> {
    let mut message = std::vec::Vec::new();
    message.extend_from_slice(b"purse-claim-v1");
    message.extend_from_slice(&run_id.to_be_bytes());
    message.extend_from_slice(&entry_index.to_be_bytes());
    let mut destination_bytes = [0u8; 56];
    destination
        .to_string()
        .copy_into_slice(&mut destination_bytes);
    message.extend_from_slice(&destination_bytes);
    assert_eq!(message.len(), 82);
    message
}

fn sign_with(env: &Env, seed: &[u8; 32], message: &[u8]) -> BytesN<64> {
    let key = SigningKey::from_bytes(seed);
    let signature = key.sign(message);
    BytesN::<64>::from_array(env, &signature.to_bytes())
}

fn sign_claim(env: &Env, run_id: u64, entry_index: u32, destination: &Address) -> BytesN<64> {
    let message = expected_claim_message(env, run_id, entry_index, destination);
    sign_with(env, &CLAIM_SEED, &message)
}

#[allow(clippy::chunks_exact_to_as_chunks)]
fn hex_to_bytes(hex: &str) -> std::vec::Vec<u8> {
    assert!(hex.len() & 1 == 0, "odd hex length");
    let mut out = std::vec::Vec::new();
    for pair in hex.as_bytes().chunks_exact(2) {
        let hi = (pair[0] as char).to_digit(16).expect("hex");
        let lo = (pair[1] as char).to_digit(16).expect("hex");
        out.push(((hi << 4) | lo) as u8);
    }
    out
}

fn capture_events(ctx: &Ctx) -> soroban_sdk::testutils::ContractEvents {
    ctx.env.events().all().filter_by_contract(&ctx.purse)
}

fn assert_purse_events(
    _ctx: &Ctx,
    events: &soroban_sdk::testutils::ContractEvents,
    expected: &Vec<(Address, Vec<Val>, Val)>,
) {
    assert_eq!(events, expected);
}

fn pay_refused(ctx: &Ctx, run_id: u64, reason: RefusalReason) -> Refusal {
    let organizer_before = ctx.balance(&ctx.organizer);
    let contract_before = ctx.balance(&ctx.purse);
    let wallet_before = ctx.balance(&ctx.wallet_a);
    let outcome = pay_one(ctx, run_id);
    let ev = capture_events(ctx);
    let refusal = match outcome {
        PayOutcome::Refused(refusal) => refusal,
        PayOutcome::Paid(_) => panic!("expected refusal"),
    };
    assert_eq!(refusal.reason, reason);

    let run = ctx.purse().get_run(&run_id).expect("run");
    assert_eq!(run.status, RunStatus::Created);
    assert!(run.receipt.is_empty());
    assert_eq!(run.refusals.len(), 1);
    assert_eq!(run.refusals.get(0).expect("refusal"), refusal);
    let entry = run.entries.get(0).expect("entry");
    assert_eq!(entry.status, EntryStatus::Pending);
    assert_eq!(entry.stroops, 0);
    assert_eq!(ctx.balance(&ctx.organizer), organizer_before);
    assert_eq!(ctx.balance(&ctx.purse), contract_before);
    assert_eq!(ctx.balance(&ctx.wallet_a), wallet_before);

    let expected = vec![
        &ctx.env,
        (
            ctx.purse.clone(),
            vec![
                &ctx.env,
                symbol_short!("refused").into_val(&ctx.env),
                run_id.into_val(&ctx.env),
            ],
            refusal.clone().into_val(&ctx.env),
        ),
    ];
    assert_purse_events(ctx, &ev, &expected);
    refusal
}

// ---------------------------------------------------------------------------
// Constructor, config and create_run.
// ---------------------------------------------------------------------------

#[test]
fn test_constructor_defaults() {
    let ctx = setup();
    let config = ctx.purse().get_config();
    assert_eq!(config.admin, ctx.admin);
    assert_eq!(config.reflector, ctx.reflector);
    assert_eq!(config.redstone, ctx.redstone);
    assert_eq!(config.xlm_sac, ctx.sac);
    assert_eq!(config.reflector_max_age, 900);
    assert_eq!(config.redstone_max_age, 21_600);
    assert_eq!(config.max_divergence_bps, 200);
    assert_eq!(config.next_run_id, 1);
    assert!(ctx.purse().get_run(&1).is_none());
    assert!(ctx.purse().get_entry(&1, &0).is_none());
}

#[test]
fn test_create_run_stores_entries_and_emits_event() {
    let ctx = setup();
    let name = String::from_str(&ctx.env, "Demo run");
    let entries = vec![
        &ctx.env,
        wallet_entry(&ctx.env, "Alice", 5000, &ctx.wallet_a),
        claim_entry(&ctx.env, "Bob", 3000, &ctx.claim_pub, NOW + 100),
    ];
    let id = ctx.purse().create_run(&ctx.organizer, &name, &entries);
    let ev = capture_events(&ctx);
    assert_eq!(id, 1);

    let run = ctx.purse().get_run(&1).expect("run");
    assert_eq!(run.id, 1);
    assert_eq!(run.organizer, ctx.organizer);
    assert_eq!(run.name, name);
    assert_eq!(run.created_at, NOW);
    assert_eq!(run.total_usd_cents, 8000);
    assert_eq!(run.status, RunStatus::Created);
    assert_eq!(run.entries.len(), 2);
    assert!(run.receipt.is_empty());
    assert!(run.refusals.is_empty());
    let first = run.entries.get(0).expect("entry 0");
    assert_eq!(first.status, EntryStatus::Pending);
    assert_eq!(first.stroops, 0);
    assert_eq!(first.claimed_at, 0);
    assert_eq!(first.claim_to, None);
    let second = ctx.purse().get_entry(&1, &1).expect("entry 1");
    assert_eq!(second.label, String::from_str(&ctx.env, "Bob"));
    assert_eq!(second.usd_cents, 3000);
    assert_eq!(second.deadline, NOW + 100);
    assert_eq!(
        second.destination,
        EntryDestination::Claim(ctx.claim_pub.clone())
    );
    assert_eq!(ctx.purse().get_config().next_run_id, 2);

    let expected = vec![
        &ctx.env,
        (
            ctx.purse.clone(),
            vec![
                &ctx.env,
                symbol_short!("created").into_val(&ctx.env),
                1u64.into_val(&ctx.env),
            ],
            (ctx.organizer.clone(), name.clone(), 8000i128, 2u32).into_val(&ctx.env),
        ),
    ];
    assert_purse_events(&ctx, &ev, &expected);

    let id2 = ctx.purse().create_run(&ctx.organizer, &name, &entries);
    assert_eq!(id2, 2);
    assert_eq!(ctx.purse().get_config().next_run_id, 3);
    assert_eq!(ctx.purse().get_entry(&1, &5), None);
}

#[test]
fn test_create_run_validation() {
    let ctx = setup();
    let name = String::from_str(&ctx.env, "Run");
    let good = vec![
        &ctx.env,
        wallet_entry(&ctx.env, "Alice", 100, &ctx.wallet_a),
    ];
    let empty_name = String::from_str(&ctx.env, "");
    assert!(ctx
        .purse()
        .try_create_run(&ctx.organizer, &empty_name, &good)
        .is_err());
    assert!(ctx
        .purse()
        .try_create_run(&ctx.organizer, &name, &Vec::new(&ctx.env))
        .is_err());

    let empty_label = vec![&ctx.env, wallet_entry(&ctx.env, "", 100, &ctx.wallet_a)];
    assert!(ctx
        .purse()
        .try_create_run(&ctx.organizer, &name, &empty_label)
        .is_err());

    let zero = vec![&ctx.env, wallet_entry(&ctx.env, "Alice", 0, &ctx.wallet_a)];
    assert!(ctx
        .purse()
        .try_create_run(&ctx.organizer, &name, &zero)
        .is_err());

    let negative = vec![&ctx.env, wallet_entry(&ctx.env, "Alice", -1, &ctx.wallet_a)];
    assert!(ctx
        .purse()
        .try_create_run(&ctx.organizer, &name, &negative)
        .is_err());

    let wallet_with_deadline = vec![
        &ctx.env,
        NewEntry {
            label: String::from_str(&ctx.env, "Alice"),
            usd_cents: 100,
            destination: EntryDestination::Wallet(ctx.wallet_a.clone()),
            deadline: NOW + 1,
        },
    ];
    assert!(ctx
        .purse()
        .try_create_run(&ctx.organizer, &name, &wallet_with_deadline)
        .is_err());

    let muxed_with_deadline = vec![
        &ctx.env,
        NewEntry {
            label: String::from_str(&ctx.env, "Alice"),
            usd_cents: 100,
            destination: EntryDestination::Muxed(ctx.muxed_base.clone(), 1),
            deadline: 1,
        },
    ];
    assert!(ctx
        .purse()
        .try_create_run(&ctx.organizer, &name, &muxed_with_deadline)
        .is_err());

    let claim_deadline_now = vec![
        &ctx.env,
        claim_entry(&ctx.env, "Bob", 100, &ctx.claim_pub, NOW),
    ];
    assert!(ctx
        .purse()
        .try_create_run(&ctx.organizer, &name, &claim_deadline_now)
        .is_err());

    let claim_deadline_past = vec![
        &ctx.env,
        claim_entry(&ctx.env, "Bob", 100, &ctx.claim_pub, NOW - 1),
    ];
    assert!(ctx
        .purse()
        .try_create_run(&ctx.organizer, &name, &claim_deadline_past)
        .is_err());

    // Failed calls do not consume a run id.
    assert_eq!(ctx.purse().get_config().next_run_id, 1);

    let claim_future = vec![
        &ctx.env,
        claim_entry(&ctx.env, "Bob", 100, &ctx.claim_pub, NOW + 1),
    ];
    assert!(ctx
        .purse()
        .try_create_run(&ctx.organizer, &name, &claim_future)
        .is_ok());
    assert_eq!(ctx.purse().get_config().next_run_id, 2);
}

// ---------------------------------------------------------------------------
// Oracle boundaries.
// ---------------------------------------------------------------------------

#[test]
fn test_reflector_age_900_passes() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.set_rate(REFLECTOR_PRICE, NOW - 900, REDSTONE_PRICE_8DP, NOW);
    match pay_one(&ctx, run_id) {
        PayOutcome::Paid(receipt) => {
            assert_eq!(receipt.rate.reflector_ts, NOW - 900);
            assert_eq!(receipt.rate.observed_at, NOW);
            assert_eq!(receipt.paid_stroops, 10_000_000);
        }
        PayOutcome::Refused(_) => panic!("expected paid at age == max"),
    }
    assert_eq!(ctx.balance(&ctx.wallet_a), 10_000_000);
}

#[test]
fn test_reflector_age_901_refuses() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.set_rate(REFLECTOR_PRICE, NOW - 901, REDSTONE_PRICE_8DP, NOW);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::ReflectorStale);
    assert_eq!(refusal.reflector_price, REFLECTOR_PRICE);
    assert_eq!(refusal.redstone_price, REDSTONE_PRICE_8DP * 1_000_000);
    assert_eq!(refusal.reflector_ts, NOW - 901);
    assert_eq!(refusal.redstone_ts, NOW);
    assert_eq!(refusal.reflector_max_age, 900);
    assert_eq!(refusal.redstone_max_age, 21_600);
    assert_eq!(refusal.max_divergence_bps, 200);
    assert_eq!(refusal.divergence_bps, 0);
    assert_eq!(refusal.observed_at, NOW);
}

#[test]
fn test_redstone_age_21600_passes() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.set_rate(REFLECTOR_PRICE, NOW, REDSTONE_PRICE_8DP, NOW - 21_600);
    match pay_one(&ctx, run_id) {
        PayOutcome::Paid(receipt) => {
            assert_eq!(receipt.rate.redstone_ts, NOW - 21_600);
            assert_eq!(receipt.rate.observed_at, NOW);
        }
        PayOutcome::Refused(_) => panic!("expected paid at age == max"),
    }
}

#[test]
fn test_redstone_age_21601_refuses() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.set_rate(REFLECTOR_PRICE, NOW, REDSTONE_PRICE_8DP, NOW - 21_601);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::RedstoneStale);
    assert_eq!(refusal.reflector_ts, NOW);
    assert_eq!(refusal.redstone_ts, NOW - 21_601);
    assert_eq!(refusal.redstone_price, REDSTONE_PRICE_8DP * 1_000_000);
}

#[test]
fn test_divergence_exactly_200_bps_passes() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    let reflector_price = 101_000_000_000_000i128;
    let redstone_price_8dp = 99_000_000i128;
    ctx.set_rate(reflector_price, NOW, redstone_price_8dp, NOW);
    match pay_one(&ctx, run_id) {
        PayOutcome::Paid(receipt) => {
            assert_eq!(receipt.rate.reflector_price, reflector_price);
            assert_eq!(receipt.rate.redstone_price, 99_000_000_000_000);
            assert_eq!(receipt.rate.median_price, 100_000_000_000_000);
            assert_eq!(receipt.rate.divergence_bps, 200);
            assert_eq!(receipt.rate.max_divergence_bps, 200);
        }
        PayOutcome::Refused(_) => panic!("expected paid at exactly 200 bps"),
    }
}

#[test]
fn test_divergence_just_over_200_bps_refuses() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    let reflector_price = 101_000_000_000_001i128;
    let redstone_price_8dp = 99_000_000i128;
    ctx.set_rate(reflector_price, NOW, redstone_price_8dp, NOW);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::Divergent);
    assert_eq!(refusal.reflector_price, reflector_price);
    assert_eq!(refusal.redstone_price, 99_000_000_000_000);
    // floor(2_000_000_000_001 * 10_000 / 100_000_000_000_000) == 200,
    // but diff * 10_000 is strictly greater than median * 200.
    assert_eq!(refusal.divergence_bps, 200);
    assert_eq!(refusal.max_divergence_bps, 200);
    assert_eq!(divergence_bps(2_000_000_000_001, 100_000_000_000_000), 200);
    assert_eq!(divergence_bps(1, 3), 3333);
    assert_eq!(divergence_bps(0, 3), 0);
    assert_eq!(divergence_bps(1, 0), 0);
}

#[test]
fn test_future_reflector_timestamp_refuses() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.set_rate(REFLECTOR_PRICE, NOW + 1, REDSTONE_PRICE_8DP, NOW);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::ReflectorFuture);
    assert_eq!(refusal.reflector_ts, NOW + 1);
    assert_eq!(refusal.observed_at, NOW);
}

#[test]
fn test_future_redstone_timestamp_refuses() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.set_rate(REFLECTOR_PRICE, NOW, REDSTONE_PRICE_8DP, NOW + 1);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::RedstoneFuture);
    assert_eq!(refusal.redstone_ts, NOW + 1);
}

#[test]
fn test_reflector_unavailable_none() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.reflector().set_mode(&2u32);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::ReflectorUnavailable);
    assert_eq!(refusal.reflector_price, 0);
    assert_eq!(refusal.reflector_ts, 0);
    assert_eq!(refusal.redstone_price, REDSTONE_PRICE_8DP * 1_000_000);
    assert_eq!(refusal.redstone_ts, NOW);
    assert_eq!(refusal.divergence_bps, 0);
}

#[test]
fn test_reflector_unavailable_wrong_decimals() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.reflector().set(&REFLECTOR_PRICE, &NOW, &7u32);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::ReflectorUnavailable);
    assert_eq!(refusal.reflector_price, 0);
    assert_eq!(refusal.reflector_ts, 0);
}

#[test]
fn test_reflector_unavailable_panics_and_zero_price() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.reflector().set_mode(&1u32);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::ReflectorUnavailable);
    assert_eq!(refusal.reflector_price, 0);

    let ctx2 = setup();
    let run_id2 = create_wallet_run(&ctx2, 100);
    ctx2.reflector().set_mode(&3u32);
    let refusal2 = pay_refused(&ctx2, run_id2, RefusalReason::ReflectorUnavailable);
    assert_eq!(refusal2.reflector_price, 0);

    let ctx3 = setup();
    let run_id3 = create_wallet_run(&ctx3, 100);
    ctx3.set_rate(0, NOW, REDSTONE_PRICE_8DP, NOW);
    let refusal3 = pay_refused(&ctx3, run_id3, RefusalReason::ReflectorUnavailable);
    assert_eq!(refusal3.reflector_price, 0);

    let ctx4 = setup();
    let run_id4 = create_wallet_run(&ctx4, 100);
    ctx4.reflector().set(&-1i128, &NOW, &14u32);
    let refusal4 = pay_refused(&ctx4, run_id4, RefusalReason::ReflectorUnavailable);
    assert_eq!(refusal4.reflector_price, 0);
}

#[test]
fn test_redstone_unavailable_returned_error_and_panic() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.redstone().set_mode(&2u32);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::RedstoneUnavailable);
    assert_eq!(refusal.redstone_price, 0);
    assert_eq!(refusal.redstone_ts, 0);
    assert_eq!(refusal.reflector_price, REFLECTOR_PRICE);
    assert_eq!(refusal.reflector_ts, NOW);
    assert_eq!(refusal.divergence_bps, 0);

    let ctx2 = setup();
    let run_id2 = create_wallet_run(&ctx2, 100);
    ctx2.redstone().set_mode(&1u32);
    let refusal2 = pay_refused(&ctx2, run_id2, RefusalReason::RedstoneUnavailable);
    assert_eq!(refusal2.redstone_price, 0);
}

#[test]
fn test_redstone_unavailable_zero_and_unscalable_price() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.set_rate(REFLECTOR_PRICE, NOW, 0, NOW);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::RedstoneUnavailable);
    assert_eq!(refusal.redstone_price, 0);
    assert_eq!(refusal.redstone_ts, 0);

    let ctx2 = setup();
    let run_id2 = create_wallet_run(&ctx2, 100);
    ctx2.set_redstone_raw(
        U256::from_u128(&ctx2.env, i128::MAX as u128),
        NOW * 1000,
        NOW * 1000,
    );
    let refusal2 = pay_refused(&ctx2, run_id2, RefusalReason::RedstoneUnavailable);
    assert_eq!(refusal2.redstone_price, 0);
    assert_eq!(refusal2.redstone_ts, 0);
}

#[test]
fn test_both_unavailable_prefers_reflector_unavailable() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.reflector().set_mode(&2u32);
    ctx.redstone().set_mode(&2u32);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::ReflectorUnavailable);
    assert_eq!(refusal.reflector_price, 0);
    assert_eq!(refusal.redstone_price, 0);
}

#[test]
fn test_get_rate_fresh_and_refused() {
    let ctx = setup();
    let quote = ctx.purse().get_rate();
    match quote {
        RateQuote::Fresh(proof) => {
            assert_eq!(proof.reflector, ctx.reflector);
            assert_eq!(proof.redstone, ctx.redstone);
            assert_eq!(proof.reflector_price, REFLECTOR_PRICE);
            assert_eq!(proof.redstone_price, REDSTONE_PRICE_8DP * 1_000_000);
            assert_eq!(proof.reflector_ts, NOW);
            assert_eq!(proof.redstone_ts, NOW);
            assert_eq!(proof.median_price, 100_000_000_000_000);
            assert_eq!(proof.divergence_bps, 0);
            assert_eq!(proof.reflector_max_age, 900);
            assert_eq!(proof.redstone_max_age, 21_600);
            assert_eq!(proof.max_divergence_bps, 200);
            assert_eq!(proof.observed_at, NOW);
        }
        RateQuote::Refused(_) => panic!("expected fresh rate"),
    }

    // get_rate never mutates a run's refusal history.
    let run_id = create_wallet_run(&ctx, 100);
    ctx.set_rate(REFLECTOR_PRICE, NOW - 901, REDSTONE_PRICE_8DP, NOW);
    match ctx.purse().get_rate() {
        RateQuote::Refused(refusal) => {
            assert_eq!(refusal.reason, RefusalReason::ReflectorStale);
        }
        RateQuote::Fresh(_) => panic!("expected refusal"),
    }
    let run = ctx.purse().get_run(&run_id).expect("run");
    assert!(run.refusals.is_empty());
    assert_eq!(run.status, RunStatus::Created);
}

#[test]
fn test_golden_redstone_30h_old_refuses() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    let stale_ts = NOW - 108_000;
    ctx.set_rate(REFLECTOR_PRICE, NOW, REDSTONE_PRICE_8DP, stale_ts);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::RedstoneStale);
    assert_eq!(refusal.redstone_ts, stale_ts);
    assert_eq!(refusal.reflector_ts, NOW);
    assert_eq!(refusal.reflector_price, REFLECTOR_PRICE);
    assert_eq!(refusal.redstone_price, 100_000_000_000_000);
    assert_eq!(refusal.observed_at, NOW);
    assert_eq!(refusal.divergence_bps, 0);

    // No token movement and no state change beyond the persisted refusal.
    assert_eq!(ctx.balance(&ctx.organizer), FUNDING);
    assert_eq!(ctx.balance(&ctx.purse), 0);
    assert_eq!(ctx.balance(&ctx.wallet_a), 0);
    let run = ctx.purse().get_run(&run_id).expect("run");
    assert_eq!(run.status, RunStatus::Created);
    assert!(run.receipt.is_empty());
    assert_eq!(run.refusals.len(), 1);
    assert_eq!(
        run.entries.get(0).expect("entry").status,
        EntryStatus::Pending
    );
    assert_eq!(run.entries.get(0).expect("entry").stroops, 0);
}

// ---------------------------------------------------------------------------
// Pay happy path, selected entries and retry.
// ---------------------------------------------------------------------------

#[test]
fn test_happy_path_wallet_muxed_claim_and_unselected() {
    let ctx = setup();
    let name = String::from_str(&ctx.env, "Full run");
    let deadline = NOW + 7 * 24 * 3600;
    let entries = vec![
        &ctx.env,
        wallet_entry(&ctx.env, "Ada", 5000, &ctx.wallet_a),
        wallet_entry(&ctx.env, "Chidi", 2000, &ctx.wallet_b),
        claim_entry(&ctx.env, "Student", 3000, &ctx.claim_pub, deadline),
        muxed_entry(&ctx.env, "Tomi", 2000, &ctx.muxed_base, 1),
    ];
    let run_id = ctx.purse().create_run(&ctx.organizer, &name, &entries);
    assert_eq!(run_id, 1);

    let selected = vec![&ctx.env, 0u32, 2u32, 3u32];
    let outcome = ctx.purse().pay_run(&run_id, &selected);
    let ev = capture_events(&ctx);
    let receipt = match outcome {
        PayOutcome::Paid(receipt) => receipt,
        PayOutcome::Refused(_) => panic!("expected paid"),
    };

    assert_eq!(receipt.rate.reflector_price, REFLECTOR_PRICE);
    assert_eq!(receipt.rate.redstone_price, 100_000_000_000_000);
    assert_eq!(receipt.rate.median_price, 100_000_000_000_000);
    assert_eq!(receipt.rate.divergence_bps, 0);
    assert_eq!(receipt.rate.observed_at, NOW);
    assert_eq!(receipt.paid_usd_cents, 10_000);
    assert_eq!(receipt.paid_stroops, 1_000_000_000);
    assert_eq!(receipt.payouts.len(), 3);
    let expected_payouts = [
        PayoutProof {
            entry_index: 0,
            usd_cents: 5000,
            stroops: 500_000_000,
            status: EntryStatus::Paid,
        },
        PayoutProof {
            entry_index: 2,
            usd_cents: 3000,
            stroops: 300_000_000,
            status: EntryStatus::Held,
        },
        PayoutProof {
            entry_index: 3,
            usd_cents: 2000,
            stroops: 200_000_000,
            status: EntryStatus::Paid,
        },
    ];
    for (i, expected) in expected_payouts.iter().enumerate() {
        assert_eq!(receipt.payouts.get(i as u32).expect("payout"), *expected);
    }

    let run = ctx.purse().get_run(&run_id).expect("run");
    assert_eq!(run.status, RunStatus::Paid);
    assert_eq!(run.receipt, Vec::from_array(&ctx.env, [receipt.clone()]));
    assert_eq!(run.total_usd_cents, 12_000);
    assert_eq!(run.refusals.len(), 0);
    assert_eq!(run.entries.get(0).expect("e0").status, EntryStatus::Paid);
    assert_eq!(run.entries.get(0).expect("e0").stroops, 500_000_000);
    assert_eq!(run.entries.get(1).expect("e1").status, EntryStatus::Pending);
    assert_eq!(run.entries.get(1).expect("e1").stroops, 0);
    assert_eq!(run.entries.get(2).expect("e2").status, EntryStatus::Held);
    assert_eq!(run.entries.get(2).expect("e2").stroops, 300_000_000);
    assert_eq!(run.entries.get(3).expect("e3").status, EntryStatus::Paid);
    assert_eq!(run.entries.get(3).expect("e3").stroops, 200_000_000);
    assert_eq!(
        run.entries.get(3).expect("e3").destination,
        EntryDestination::Muxed(ctx.muxed_base.clone(), 1)
    );

    assert_eq!(ctx.balance(&ctx.organizer), FUNDING - 1_000_000_000);
    assert_eq!(ctx.balance(&ctx.wallet_a), 500_000_000);
    assert_eq!(ctx.balance(&ctx.wallet_b), 0);
    assert_eq!(ctx.balance(&ctx.muxed_base), 200_000_000);
    assert_eq!(ctx.balance(&ctx.purse), 300_000_000);
    let total = ctx.balance(&ctx.organizer)
        + ctx.balance(&ctx.wallet_a)
        + ctx.balance(&ctx.wallet_b)
        + ctx.balance(&ctx.muxed_base)
        + ctx.balance(&ctx.purse);
    assert_eq!(total, FUNDING);

    let expected = vec![
        &ctx.env,
        (
            ctx.purse.clone(),
            vec![
                &ctx.env,
                symbol_short!("receipt").into_val(&ctx.env),
                1u64.into_val(&ctx.env),
            ],
            receipt.clone().into_val(&ctx.env),
        ),
    ];
    assert_purse_events(&ctx, &ev, &expected);

    // Already-paid or held ENTRIES cannot be paid again; the failed attempts
    // (even mixed with the still-Pending entry 1) change nothing.
    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &vec![&ctx.env, 0u32])
        .is_err());
    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &vec![&ctx.env, 2u32])
        .is_err());
    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &vec![&ctx.env, 1u32, 0u32])
        .is_err());
    assert_eq!(
        ctx.purse().get_entry(&run_id, &1).expect("e1").status,
        EntryStatus::Pending
    );
    assert_eq!(ctx.balance(&ctx.organizer), FUNDING - 1_000_000_000);
    assert_eq!(ctx.purse().get_run(&run_id).expect("run").receipt.len(), 1);
}

#[test]
fn test_pay_run_preserves_selected_order() {
    let ctx = setup();
    let entries = vec![
        &ctx.env,
        wallet_entry(&ctx.env, "A", 100, &ctx.wallet_a),
        wallet_entry(&ctx.env, "B", 200, &ctx.wallet_b),
    ];
    let run_id = ctx.purse().create_run(
        &ctx.organizer,
        &String::from_str(&ctx.env, "Order"),
        &entries,
    );
    match ctx.purse().pay_run(&run_id, &vec![&ctx.env, 1u32, 0u32]) {
        PayOutcome::Paid(receipt) => {
            assert_eq!(receipt.payouts.get(0).expect("p0").entry_index, 1);
            assert_eq!(receipt.payouts.get(1).expect("p1").entry_index, 0);
            assert_eq!(receipt.payouts.get(0).expect("p0").stroops, 20_000_000);
            assert_eq!(receipt.payouts.get(1).expect("p1").stroops, 10_000_000);
            assert_eq!(receipt.paid_usd_cents, 300);
            assert_eq!(receipt.paid_stroops, 30_000_000);
        }
        PayOutcome::Refused(_) => panic!("expected paid"),
    }
    assert_eq!(ctx.balance(&ctx.wallet_a), 10_000_000);
    assert_eq!(ctx.balance(&ctx.wallet_b), 20_000_000);
}

#[test]
fn test_pay_run_invalid_args() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &Vec::new(&ctx.env))
        .is_err());
    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &vec![&ctx.env, 0u32, 0u32])
        .is_err());
    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &vec![&ctx.env, 1u32])
        .is_err());
    assert!(ctx
        .purse()
        .try_pay_run(&99u64, &vec![&ctx.env, 0u32])
        .is_err());
    let run = ctx.purse().get_run(&run_id).expect("run");
    assert_eq!(run.status, RunStatus::Created);
    assert!(run.refusals.is_empty());
    assert_eq!(ctx.balance(&ctx.organizer), FUNDING);
}

#[test]
fn test_refusal_then_fresh_retry_succeeds() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    ctx.set_rate(REFLECTOR_PRICE, NOW - 901, REDSTONE_PRICE_8DP, NOW);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::ReflectorStale);
    assert_eq!(ctx.purse().get_run(&run_id).expect("run").refusals.len(), 1);

    ctx.set_rate(REFLECTOR_PRICE, NOW, REDSTONE_PRICE_8DP, NOW);
    match pay_one(&ctx, run_id) {
        PayOutcome::Paid(receipt) => {
            assert_eq!(receipt.paid_stroops, 10_000_000);
            assert_eq!(receipt.payouts.len(), 1);
        }
        PayOutcome::Refused(_) => panic!("expected paid after fresh feed"),
    }
    let run = ctx.purse().get_run(&run_id).expect("run");
    assert_eq!(run.status, RunStatus::Paid);
    assert_eq!(run.refusals.len(), 1);
    assert_eq!(run.refusals.get(0).expect("refusal"), refusal);
    assert_eq!(run.entries.get(0).expect("entry").status, EntryStatus::Paid);
    assert_eq!(run.entries.get(0).expect("entry").stroops, 10_000_000);
    assert_eq!(ctx.balance(&ctx.wallet_a), 10_000_000);
    assert_eq!(ctx.balance(&ctx.organizer), FUNDING - 10_000_000);
}

// ---------------------------------------------------------------------------
// Claim.
// ---------------------------------------------------------------------------

#[test]
fn test_claim_message_exact_and_known_ed25519_vector() {
    let env = Env::default();
    let destination = Address::from_str(&env, FIXED_DESTINATION);
    let message = claim_message(&env, 1, 2, &destination);
    let mut actual = std::vec::Vec::new();
    for i in 0..message.len() {
        actual.push(message.get(i).expect("byte"));
    }
    let expected = expected_claim_message(&env, 1, 2, &destination);
    assert_eq!(actual, expected);
    assert_eq!(actual.len(), 82);
    assert_eq!(&actual[..14], b"purse-claim-v1");
    assert_eq!(&actual[14..22], &1u64.to_be_bytes());
    assert_eq!(&actual[22..26], &2u32.to_be_bytes());
    assert_eq!(&actual[26..], FIXED_DESTINATION.as_bytes());
    assert_eq!(
        actual,
        hex_to_bytes(FIXED_MESSAGE_HEX),
        "message bytes must match the documented 82-byte layout"
    );

    let public_key = hex_to_bytes(FIXED_PUBKEY_HEX);
    let signature = hex_to_bytes(FIXED_SIGNATURE_HEX);
    assert_eq!(public_key.len(), 32);
    assert_eq!(signature.len(), 64);
    let public_key_array: [u8; 32] = public_key.try_into().expect("32 bytes");
    let signature_array: [u8; 64] = signature.try_into().expect("64 bytes");
    let key = SigningKey::from_bytes(&CLAIM_SEED);
    assert_eq!(key.verifying_key().to_bytes(), public_key_array);
    assert_eq!(
        key.sign(&expected).to_bytes(),
        signature_array,
        "signature must match the known vector"
    );
}

#[test]
fn test_claim_valid_succeeds() {
    let ctx = setup();
    let deadline = NOW + 100;
    let run_id = create_claim_run(&ctx, 3000, deadline);
    let stroops = pay_claim_run(&ctx, run_id);
    assert_eq!(stroops, 300_000_000);
    assert_eq!(ctx.balance(&ctx.purse), 300_000_000);
    assert_eq!(ctx.balance(&ctx.organizer), FUNDING - 300_000_000);

    let destination = Address::from_str(&ctx.env, FIXED_DESTINATION);
    let signature = sign_claim(&ctx.env, run_id, 0, &destination);
    let returned = ctx.purse().claim(&run_id, &0u32, &destination, &signature);
    let ev = capture_events(&ctx);
    assert_eq!(returned, 300_000_000);

    let entry = ctx.purse().get_entry(&run_id, &0).expect("entry");
    assert_eq!(entry.status, EntryStatus::Claimed);
    assert_eq!(entry.claimed_at, NOW);
    assert_eq!(entry.claim_to, Some(destination.clone()));
    assert_eq!(entry.stroops, 300_000_000);
    assert_eq!(ctx.balance(&destination), 300_000_000);
    assert_eq!(ctx.balance(&ctx.purse), 0);
    assert_eq!(ctx.balance(&ctx.organizer), FUNDING - 300_000_000);

    let expected = vec![
        &ctx.env,
        (
            ctx.purse.clone(),
            vec![
                &ctx.env,
                symbol_short!("claimed").into_val(&ctx.env),
                run_id.into_val(&ctx.env),
                0u32.into_val(&ctx.env),
            ],
            (destination.clone(), 300_000_000i128).into_val(&ctx.env),
        ),
    ];
    assert_purse_events(&ctx, &ev, &expected);

    // Replay fails and leaves state untouched.
    assert!(ctx
        .purse()
        .try_claim(&run_id, &0u32, &destination, &signature)
        .is_err());
    let entry = ctx.purse().get_entry(&run_id, &0).expect("entry");
    assert_eq!(entry.status, EntryStatus::Claimed);
    assert_eq!(ctx.balance(&destination), 300_000_000);
}

#[test]
fn test_claim_wrong_signature_fails() {
    let ctx = setup();
    let run_id = create_claim_run(&ctx, 3000, NOW + 100);
    pay_claim_run(&ctx, run_id);
    let destination = Address::from_str(&ctx.env, FIXED_DESTINATION);

    let valid = sign_claim(&ctx.env, run_id, 0, &destination);
    let mut bad_bytes = valid.to_array();
    bad_bytes[0] ^= 1;
    let bad = BytesN::<64>::from_array(&ctx.env, &bad_bytes);
    assert!(ctx
        .purse()
        .try_claim(&run_id, &0u32, &destination, &bad)
        .is_err());

    // Wrong run id in the signed message.
    let wrong_run = sign_claim(&ctx.env, run_id + 1, 0, &destination);
    assert!(ctx
        .purse()
        .try_claim(&run_id, &0u32, &destination, &wrong_run)
        .is_err());

    // Wrong entry index in the signed message.
    let wrong_index = sign_claim(&ctx.env, run_id, 1, &destination);
    assert!(ctx
        .purse()
        .try_claim(&run_id, &0u32, &destination, &wrong_index)
        .is_err());

    let entry = ctx.purse().get_entry(&run_id, &0).expect("entry");
    assert_eq!(entry.status, EntryStatus::Held);
    assert_eq!(ctx.balance(&destination), 0);
    assert_eq!(ctx.balance(&ctx.purse), 300_000_000);
}

#[test]
fn test_claim_wrong_destination_fails() {
    let ctx = setup();
    let run_id = create_claim_run(&ctx, 3000, NOW + 100);
    pay_claim_run(&ctx, run_id);
    let destination = Address::from_str(&ctx.env, FIXED_DESTINATION);
    let other = Address::generate(&ctx.env);
    let signature_for_other = sign_claim(&ctx.env, run_id, 0, &other);
    assert!(ctx
        .purse()
        .try_claim(&run_id, &0u32, &destination, &signature_for_other)
        .is_err());
    let entry = ctx.purse().get_entry(&run_id, &0).expect("entry");
    assert_eq!(entry.status, EntryStatus::Held);
    assert_eq!(ctx.balance(&destination), 0);
}

#[test]
fn test_claim_wrong_signer_fails() {
    let ctx = setup();
    let run_id = create_claim_run(&ctx, 3000, NOW + 100);
    pay_claim_run(&ctx, run_id);
    let destination = Address::from_str(&ctx.env, FIXED_DESTINATION);
    let message = expected_claim_message(&ctx.env, run_id, 0, &destination);
    let signature = sign_with(&ctx.env, &[9u8; 32], &message);
    assert!(ctx
        .purse()
        .try_claim(&run_id, &0u32, &destination, &signature)
        .is_err());
    let entry = ctx.purse().get_entry(&run_id, &0).expect("entry");
    assert_eq!(entry.status, EntryStatus::Held);
}

#[test]
fn test_claim_deadline_inclusive() {
    let ctx = setup();
    let deadline = NOW + 100;
    let run_id = create_claim_run(&ctx, 3000, deadline);
    pay_claim_run(&ctx, run_id);
    let destination = Address::from_str(&ctx.env, FIXED_DESTINATION);
    let signature = sign_claim(&ctx.env, run_id, 0, &destination);
    ctx.advance_to(deadline);
    let returned = ctx.purse().claim(&run_id, &0u32, &destination, &signature);
    assert_eq!(returned, 300_000_000);
    let entry = ctx.purse().get_entry(&run_id, &0).expect("entry");
    assert_eq!(entry.status, EntryStatus::Claimed);
    assert_eq!(entry.claimed_at, deadline);
}

#[test]
fn test_claim_expired_fails() {
    let ctx = setup();
    let deadline = NOW + 100;
    let run_id = create_claim_run(&ctx, 3000, deadline);
    pay_claim_run(&ctx, run_id);
    let destination = Address::from_str(&ctx.env, FIXED_DESTINATION);
    let signature = sign_claim(&ctx.env, run_id, 0, &destination);
    ctx.advance_to(deadline + 1);
    assert!(ctx
        .purse()
        .try_claim(&run_id, &0u32, &destination, &signature)
        .is_err());
    let entry = ctx.purse().get_entry(&run_id, &0).expect("entry");
    assert_eq!(entry.status, EntryStatus::Held);
    assert_eq!(entry.claimed_at, 0);
    assert_eq!(ctx.balance(&destination), 0);
}

#[test]
fn test_claim_wrong_entry_kind_and_unpaid_run_fail() {
    let ctx = setup();
    let run_id = create_claim_run(&ctx, 3000, NOW + 100);
    let destination = Address::from_str(&ctx.env, FIXED_DESTINATION);
    let signature = sign_claim(&ctx.env, run_id, 0, &destination);
    // Run is still Created (not Paid).
    assert!(ctx
        .purse()
        .try_claim(&run_id, &0u32, &destination, &signature)
        .is_err());

    let wallet_run = create_wallet_run(&ctx, 100);
    pay_one(&ctx, wallet_run);
    let wallet_sig = sign_claim(&ctx.env, wallet_run, 0, &destination);
    assert!(ctx
        .purse()
        .try_claim(&wallet_run, &0u32, &destination, &wallet_sig)
        .is_err());
    assert!(ctx
        .purse()
        .try_claim(&wallet_run, &5u32, &destination, &wallet_sig)
        .is_err());
}

// ---------------------------------------------------------------------------
// Reclaim.
// ---------------------------------------------------------------------------

#[test]
fn test_reclaim_before_and_at_deadline_fails() {
    let ctx = setup();
    let deadline = NOW + 100;
    let run_id = create_claim_run(&ctx, 3000, deadline);
    pay_claim_run(&ctx, run_id);
    assert!(ctx.purse().try_reclaim(&run_id, &0u32).is_err());
    ctx.advance_to(deadline);
    assert!(ctx.purse().try_reclaim(&run_id, &0u32).is_err());
    let entry = ctx.purse().get_entry(&run_id, &0).expect("entry");
    assert_eq!(entry.status, EntryStatus::Held);
    assert_eq!(ctx.balance(&ctx.purse), 300_000_000);
}

#[test]
fn test_reclaim_after_deadline_succeeds() {
    let ctx = setup();
    let deadline = NOW + 100;
    let run_id = create_claim_run(&ctx, 3000, deadline);
    let stroops = pay_claim_run(&ctx, run_id);
    assert_eq!(stroops, 300_000_000);
    ctx.advance_to(deadline + 1);

    let organizer_before = ctx.balance(&ctx.organizer);
    let returned = ctx.purse().reclaim(&run_id, &0u32);
    let ev = capture_events(&ctx);
    assert_eq!(returned, 300_000_000);
    assert_eq!(ctx.balance(&ctx.organizer), organizer_before + 300_000_000);
    assert_eq!(ctx.balance(&ctx.purse), 0);

    let entry = ctx.purse().get_entry(&run_id, &0).expect("entry");
    assert_eq!(entry.status, EntryStatus::Reclaimed);
    assert_eq!(entry.claimed_at, 0);
    assert_eq!(entry.claim_to, None);

    let expected = vec![
        &ctx.env,
        (
            ctx.purse.clone(),
            vec![
                &ctx.env,
                symbol_short!("reclaimed").into_val(&ctx.env),
                run_id.into_val(&ctx.env),
                0u32.into_val(&ctx.env),
            ],
            (ctx.organizer.clone(), 300_000_000i128).into_val(&ctx.env),
        ),
    ];
    assert_purse_events(&ctx, &ev, &expected);

    // Reclaim is one-time, and a claimed entry can no longer be claimed.
    assert!(ctx.purse().try_reclaim(&run_id, &0u32).is_err());
    let destination = Address::from_str(&ctx.env, FIXED_DESTINATION);
    let signature = sign_claim(&ctx.env, run_id, 0, &destination);
    assert!(ctx
        .purse()
        .try_claim(&run_id, &0u32, &destination, &signature)
        .is_err());
}

#[test]
fn test_reclaim_non_claim_and_not_held_fail() {
    let ctx = setup();
    let wallet_run = create_wallet_run(&ctx, 100);
    pay_one(&ctx, wallet_run);
    ctx.advance_to(NOW + 10_000);
    assert!(ctx.purse().try_reclaim(&wallet_run, &0u32).is_err());

    let unpaid_claim = create_claim_run(&ctx, 3000, NOW + 10_100);
    ctx.advance_to(NOW + 20_000);
    assert!(ctx.purse().try_reclaim(&unpaid_claim, &0u32).is_err());
}

#[test]
fn test_reclaim_after_claim_fails() {
    let ctx = setup();
    let deadline = NOW + 100;
    let run_id = create_claim_run(&ctx, 3000, deadline);
    pay_claim_run(&ctx, run_id);
    let destination = Address::from_str(&ctx.env, FIXED_DESTINATION);
    let signature = sign_claim(&ctx.env, run_id, 0, &destination);
    ctx.purse().claim(&run_id, &0u32, &destination, &signature);
    ctx.advance_to(deadline + 1);
    assert!(ctx.purse().try_reclaim(&run_id, &0u32).is_err());
    let entry = ctx.purse().get_entry(&run_id, &0).expect("entry");
    assert_eq!(entry.status, EntryStatus::Claimed);
}

// ---------------------------------------------------------------------------
// Limits and authorization.
// ---------------------------------------------------------------------------

#[test]
fn test_set_limits_updates_config_and_emits_event() {
    let ctx = setup();
    let admin_invoke = MockAuthInvoke {
        contract: &ctx.purse,
        fn_name: "set_limits",
        args: (600u64, 7200u64, 150u32).into_val(&ctx.env),
        sub_invokes: &[],
    };
    ctx.env.mock_auths(&[MockAuth {
        address: &ctx.admin,
        invoke: &admin_invoke,
    }]);
    ctx.purse().set_limits(&600, &7200, &150);
    let ev = capture_events(&ctx);
    let auths = ctx.env.auths();
    let config = ctx.purse().get_config();
    assert_eq!(config.reflector_max_age, 600);
    assert_eq!(config.redstone_max_age, 7200);
    assert_eq!(config.max_divergence_bps, 150);
    assert_eq!(config.next_run_id, 1);
    assert_eq!(config.admin, ctx.admin);
    assert_eq!(config.reflector, ctx.reflector);
    assert_eq!(config.redstone, ctx.redstone);
    assert_eq!(config.xlm_sac, ctx.sac);

    let expected = vec![
        &ctx.env,
        (
            ctx.purse.clone(),
            vec![&ctx.env, symbol_short!("limits").into_val(&ctx.env)],
            (600u64, 7200u64, 150u32).into_val(&ctx.env),
        ),
    ];
    assert_purse_events(&ctx, &ev, &expected);

    assert!(auths.iter().any(|(address, _)| address == &ctx.admin));
}

#[test]
fn test_set_limits_validation() {
    let ctx = setup();
    assert!(ctx.purse().try_set_limits(&0, &21_600, &200).is_err());
    assert!(ctx.purse().try_set_limits(&900, &0, &200).is_err());
    assert!(ctx.purse().try_set_limits(&900, &21_600, &10_001).is_err());
    let config = ctx.purse().get_config();
    assert_eq!(config.reflector_max_age, 900);
    assert_eq!(config.redstone_max_age, 21_600);
    assert_eq!(config.max_divergence_bps, 200);

    assert!(ctx.purse().try_set_limits(&900, &21_600, &10_000).is_ok());
    assert!(ctx.purse().try_set_limits(&1, &1, &0).is_ok());
    let config = ctx.purse().get_config();
    assert_eq!(config.reflector_max_age, 1);
    assert_eq!(config.redstone_max_age, 1);
    assert_eq!(config.max_divergence_bps, 0);
}

#[test]
fn test_set_limits_requires_admin_auth() {
    let ctx = setup();
    let non_admin = Address::generate(&ctx.env);
    let non_admin_invoke = MockAuthInvoke {
        contract: &ctx.purse,
        fn_name: "set_limits",
        args: (600u64, 7200u64, 150u32).into_val(&ctx.env),
        sub_invokes: &[],
    };
    ctx.env.mock_auths(&[MockAuth {
        address: &non_admin,
        invoke: &non_admin_invoke,
    }]);
    assert!(ctx.purse().try_set_limits(&600, &7200, &150).is_err());

    ctx.env.set_auths(&[]);
    assert!(ctx.purse().try_set_limits(&600, &7200, &150).is_err());
    let config = ctx.purse().get_config();
    assert_eq!(config.reflector_max_age, 900);
    assert_eq!(config.redstone_max_age, 21_600);
    assert_eq!(config.max_divergence_bps, 200);
}

#[test]
fn test_auth_required_for_mutations_and_views_open() {
    let ctx = setup();
    let entries = vec![
        &ctx.env,
        wallet_entry(&ctx.env, "Alice", 100, &ctx.wallet_a),
    ];
    let name = String::from_str(&ctx.env, "Run");
    let run_id = ctx.purse().create_run(&ctx.organizer, &name, &entries);

    ctx.env.set_auths(&[]);
    assert!(ctx
        .purse()
        .try_create_run(&ctx.organizer, &name, &entries)
        .is_err());
    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &vec![&ctx.env, 0u32])
        .is_err());
    assert!(ctx.purse().try_set_limits(&600, &7200, &150).is_err());
    // Views need no auth.
    let config = ctx.purse().get_config();
    assert_eq!(config.reflector_max_age, 900);
    assert!(ctx.purse().get_run(&run_id).is_some());
    assert!(ctx.purse().get_entry(&run_id, &0).is_some());
    assert!(matches!(ctx.purse().get_rate(), RateQuote::Fresh(_)));

    // Claim and reclaim also require auth.
    ctx.env.mock_all_auths();
    let deadline = NOW + 100;
    let claim_run = create_claim_run(&ctx, 3000, deadline);
    pay_claim_run(&ctx, claim_run);
    let destination = Address::from_str(&ctx.env, FIXED_DESTINATION);
    let signature = sign_claim(&ctx.env, claim_run, 0, &destination);
    ctx.env.set_auths(&[]);
    assert!(ctx
        .purse()
        .try_claim(&claim_run, &0u32, &destination, &signature)
        .is_err());
    ctx.env.mock_all_auths();
    ctx.advance_to(deadline + 1);
    ctx.env.set_auths(&[]);
    assert!(ctx.purse().try_reclaim(&claim_run, &0u32).is_err());
}

#[test]
fn test_limits_change_affects_refusal_and_retry() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    // RedStone age 2 s passes default 21_600 s but fails a 1 s limit.
    ctx.set_rate(REFLECTOR_PRICE, NOW, REDSTONE_PRICE_8DP, NOW - 2);
    ctx.purse().set_limits(&900, &1, &200);
    let refusal = pay_refused(&ctx, run_id, RefusalReason::RedstoneStale);
    assert_eq!(refusal.redstone_max_age, 1);
    assert_eq!(refusal.redstone_ts, NOW - 2);

    // Restore defaults and retry with a fresh feed.
    ctx.purse().set_limits(&900, &21_600, &200);
    ctx.set_rate(REFLECTOR_PRICE, NOW, REDSTONE_PRICE_8DP, NOW);
    match pay_one(&ctx, run_id) {
        PayOutcome::Paid(receipt) => assert_eq!(receipt.paid_stroops, 10_000_000),
        PayOutcome::Refused(_) => panic!("expected paid"),
    }
    let config = ctx.purse().get_config();
    assert_eq!(config.reflector_max_age, 900);
    assert_eq!(config.redstone_max_age, 21_600);
    assert_eq!(config.max_divergence_bps, 200);
}

// ---------------------------------------------------------------------------
// Conversion property tests.
// ---------------------------------------------------------------------------

fn next_rand(state: u64) -> u64 {
    let mut x = state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    x
}

#[test]
fn test_conversion_floor_property() {
    let scale = 10_000_000_000_000_000_000i128;
    let mut state: u64 = 0x9E37_79B9_7F4A_7C15;
    let mut sum_cents: i128;
    let mut sum_stroops: i128;
    for _ in 0..2000 {
        state = next_rand(state);
        let median = 1 + (state as i128 % 1_000_000_000_000_000_000);
        state = next_rand(state);
        let cents = 1 + (state as i128 % 1_000_000_000_000);

        let stroops = usd_cents_to_stroops(cents, median);
        assert!(stroops >= 1);
        let upper = cents.checked_mul(scale).expect("cents scale");
        let lower = stroops.checked_mul(median).expect("stroops scale");
        assert!(lower <= upper);
        let next_lower = (stroops + 1)
            .checked_mul(median)
            .expect("next stroops scale");
        assert!(next_lower > upper, "conversion must be floor");

        // A batch sharing one median: sum of per-entry floors never exceeds
        // the exact amount owed for the summed cents.
        sum_cents = cents;
        sum_stroops = stroops;
        for _ in 0..4 {
            state = next_rand(state);
            let extra = 1 + (state as i128 % 1_000_000_000_000);
            sum_cents += extra;
            sum_stroops += usd_cents_to_stroops(extra, median);
        }
        let total_upper = sum_cents.checked_mul(scale).expect("total upper");
        let total_lower = sum_stroops.checked_mul(median).expect("total lower");
        assert!(total_lower <= total_upper, "sum of floors <= floor of sum");
    }
}

#[test]
fn test_conversion_specific_values() {
    let scale = 10_000_000_000_000_000_000i128;
    assert_eq!(usd_cents_to_stroops(1, 1), scale);
    assert_eq!(usd_cents_to_stroops(1, scale), 1);
    assert_eq!(usd_cents_to_stroops(3, 2), 15_000_000_000_000_000_000);
    assert_eq!(usd_cents_to_stroops(5000, 100_000_000_000_000), 500_000_000);
    assert_eq!(usd_cents_to_stroops(3000, 100_000_000_000_000), 300_000_000);
    assert_eq!(usd_cents_to_stroops(100, 11_485_394_608_893), 87_067_099);
}

// ---------------------------------------------------------------------------
// Money adds up after any sequence of actions.
// ---------------------------------------------------------------------------

/// Balances and statuses, to see that a refused call changed nothing.
type Books = (i128, i128, std::vec::Vec<EntryStatus>);

/// Read two runs from the contract and check that every stroop is where the receipts say it is.
/// Nothing here comes from what the test thinks it did.
fn check_books(ctx: &Ctx, at: &str) -> Books {
    let (mut held, mut spent) = (0i128, 0i128);
    let mut statuses = std::vec::Vec::new();
    for run_id in 1..=2u64 {
        let run = ctx.purse().get_run(&run_id).expect("run");
        for entry in run.entries.iter() {
            match entry.status {
                EntryStatus::Held => held += entry.stroops,
                EntryStatus::Paid | EntryStatus::Claimed => spent += entry.stroops,
                EntryStatus::Pending | EntryStatus::Reclaimed => {}
            }
            statuses.push(entry.status);
        }
        let mut paid = std::vec::Vec::new();
        for receipt in run.receipt.iter() {
            let (rate, mut total) = (&receipt.rate, 0i128);
            let midpoint = (rate.reflector_price + rate.redstone_price) / 2;
            assert_eq!(rate.median_price, midpoint, "{at}: midpoint");
            for payout in receipt.payouts.iter() {
                let entry = run.entries.get(payout.entry_index).expect("entry");
                assert!(!paid.contains(&payout.entry_index), "{at}: paid twice");
                assert_eq!(payout.usd_cents, entry.usd_cents, "{at}: dollars");
                let owed = payout.usd_cents * 10i128.pow(19) / midpoint;
                assert_eq!(payout.stroops, owed, "{at}: amount");
                paid.push(payout.entry_index);
                total += payout.stroops;
            }
            assert_eq!(receipt.paid_stroops, total, "{at}: receipt total");
        }
    }
    let (contract, organizer) = (ctx.balance(&ctx.purse), ctx.balance(&ctx.organizer));
    assert_eq!(contract, held, "{at}: the contract holds what waits");
    assert_eq!(FUNDING - organizer, spent + held, "{at}: what was spent");
    (contract, organizer, statuses)
}

#[test]
fn test_money_adds_up_after_any_sequence_of_actions() {
    for seed in 1..=15u64 {
        // No snapshot files: this makes thousands of calls.
        let ctx = setup_in(Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        }));
        let mut state = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15);
        let mut roll = |sides: u64| {
            state = next_rand(state);
            state % sides
        };
        for _ in 0..2 {
            let mut entries = Vec::new(&ctx.env);
            for _ in 0..4 {
                let (cents, deadline) = (1 + roll(500_000) as i128, NOW + 1 + roll(5_000_000));
                entries.push_back(match roll(4) {
                    0 => wallet_entry(&ctx.env, "wallet", cents, &ctx.wallet_a),
                    1 => muxed_entry(&ctx.env, "muxed", cents, &ctx.muxed_base, roll(99)),
                    _ => claim_entry(&ctx.env, "claim", cents, &ctx.claim_pub, deadline),
                });
            }
            let name = String::from_str(&ctx.env, "Run");
            ctx.purse().create_run(&ctx.organizer, &name, &entries);
        }

        let mut books = check_books(&ctx, "created");
        for step in 0..40 {
            let (run_id, index) = (1 + roll(2), roll(4) as u32);
            let entry = ctx.purse().get_entry(&run_id, &index).expect("entry");
            let now = ctx.env.ledger().timestamp();
            let (pending, held) = (
                entry.status == EntryStatus::Pending,
                entry.status == EntryStatus::Held,
            );
            let one = vec![&ctx.env, index];
            // Each action says whether the contract has to accept it.
            let (action, accepted, expected) = match roll(9) {
                0..=2 => {
                    let done = ctx.purse().try_pay_run(&run_id, &one);
                    ("pay", matches!(done, Ok(Ok(PayOutcome::Paid(_)))), pending)
                }
                3 => {
                    let twice = vec![&ctx.env, index, index];
                    let done = ctx.purse().try_pay_run(&run_id, &twice);
                    ("pay twice at once", done.is_ok(), false)
                }
                4 => {
                    let stale = now - 901;
                    ctx.set_rate(REFLECTOR_PRICE, stale, REDSTONE_PRICE_8DP, now);
                    let done = ctx.purse().try_pay_run(&run_id, &one);
                    ctx.set_rate(REFLECTOR_PRICE, now, REDSTONE_PRICE_8DP, now);
                    let paid = matches!(done, Ok(Ok(PayOutcome::Paid(_))));
                    ("pay at a stale price", paid, false)
                }
                5 => {
                    let to = EntryDestination::Wallet(ctx.wallet_b.clone());
                    let done = ctx.purse().try_set_destination(&run_id, &index, &to, &0);
                    ("change the destination", done.is_ok(), pending)
                }
                6 => {
                    // Signed for one wallet, sometimes sent by another.
                    let honest = roll(3) > 0;
                    let to = if honest { &ctx.wallet_a } else { &ctx.wallet_b };
                    let signature = sign_claim(&ctx.env, run_id, index, &ctx.wallet_a);
                    let done = ctx.purse().try_claim(&run_id, &index, to, &signature);
                    let due = held && honest && now <= entry.deadline;
                    ("claim", done.is_ok(), due)
                }
                7 => {
                    let done = ctx.purse().try_reclaim(&run_id, &index);
                    ("take back", done.is_ok(), held && now > entry.deadline)
                }
                _ => {
                    // Time passes, and both prices move together, within the limits.
                    let (later, price) =
                        (now + roll(900_000), 5_000_000 + roll(90_000_000) as i128);
                    ctx.advance_to(later);
                    let nearby = price * 1_000_000 + roll(price as u64 * 10_000) as i128;
                    ctx.set_rate(nearby, later, price, later);
                    ("wait", false, false)
                }
            };
            let at = std::format!("seed {seed}, step {step}, {action}");
            assert_eq!(accepted, expected, "{at}: accepted");
            let after = check_books(&ctx, &at);
            if !accepted {
                assert_eq!(after, books, "{at}: a refused call changed something");
            }
            books = after;
        }
    }
}

// ---------------------------------------------------------------------------
// Sanity: helper types remain usable from tests.
// ---------------------------------------------------------------------------

#[test]
fn test_entry_and_run_are_reachable() {
    let ctx = setup();
    let run_id = create_wallet_run(&ctx, 100);
    let run: Run = ctx.purse().get_run(&run_id).expect("run");
    let entry: Entry = run.entries.get(0).expect("entry");
    assert_eq!(
        entry.destination,
        EntryDestination::Wallet(ctx.wallet_a.clone())
    );
    let receipt: Receipt = match pay_one(&ctx, run_id) {
        PayOutcome::Paid(receipt) => receipt,
        PayOutcome::Refused(_) => panic!("expected paid"),
    };
    let rate: RateProof = receipt.rate.clone();
    assert_eq!(rate.median_price, 100_000_000_000_000);
    let _: Bytes = claim_message(
        &ctx.env,
        run_id,
        0,
        &Address::from_str(&ctx.env, FIXED_DESTINATION),
    );
}

// ---------------------------------------------------------------------------
// Multi-round payment and set_destination.
// ---------------------------------------------------------------------------

fn paid(outcome: PayOutcome) -> Receipt {
    match outcome {
        PayOutcome::Paid(receipt) => receipt,
        PayOutcome::Refused(_) => panic!("expected paid"),
    }
}

/// Run with three wallet entries (50, 20, 30 USD); entry 2 starts at an unusable address.
fn create_three_wallet_run(ctx: &Ctx, bad: &Address) -> u64 {
    let entries = vec![
        &ctx.env,
        wallet_entry(&ctx.env, "Ada", 5000, &ctx.wallet_a),
        wallet_entry(&ctx.env, "Chidi", 2000, &ctx.wallet_b),
        wallet_entry(&ctx.env, "Blocked", 3000, bad),
    ];
    ctx.purse().create_run(
        &ctx.organizer,
        &String::from_str(&ctx.env, "Three"),
        &entries,
    )
}

#[test]
fn test_fix_destination_then_pay_second_round_at_new_price() {
    let ctx = setup();
    let bad = Address::generate(&ctx.env);
    let good = Address::generate(&ctx.env);
    let run_id = create_three_wallet_run(&ctx, &bad);

    // Round 1 at 1.00 USD/XLM: entries 0 and 1 only.
    let receipt1 = paid(ctx.purse().pay_run(&run_id, &vec![&ctx.env, 0u32, 1u32]));
    assert_eq!(receipt1.paid_stroops, 700_000_000);
    assert_eq!(ctx.balance(&ctx.organizer), FUNDING - 700_000_000);
    assert_eq!(ctx.balance(&ctx.wallet_a), 500_000_000);
    assert_eq!(ctx.balance(&ctx.wallet_b), 200_000_000);
    assert_eq!(ctx.balance(&bad), 0);
    assert_eq!(ctx.balance(&ctx.purse), 0);
    let run = ctx.purse().get_run(&run_id).expect("run");
    assert_eq!(run.status, RunStatus::Paid);
    assert_eq!(run.receipt.len(), 1);
    let e0_before = run.entries.get(0).expect("e0");
    let e1_before = run.entries.get(1).expect("e1");
    assert_eq!(run.entries.get(2).expect("e2").status, EntryStatus::Pending);

    // Organizer fixes entry 2.
    ctx.purse().set_destination(
        &run_id,
        &2u32,
        &EntryDestination::Wallet(good.clone()),
        &0u64,
    );
    let ev = capture_events(&ctx);
    let expected = vec![
        &ctx.env,
        (
            ctx.purse.clone(),
            vec![
                &ctx.env,
                symbol_short!("destset").into_val(&ctx.env),
                run_id.into_val(&ctx.env),
                2u32.into_val(&ctx.env),
            ],
            (EntryDestination::Wallet(good.clone()), 0u64).into_val(&ctx.env),
        ),
    ];
    assert_purse_events(&ctx, &ev, &expected);
    let e2 = ctx.purse().get_entry(&run_id, &2).expect("e2");
    assert_eq!(e2.destination, EntryDestination::Wallet(good.clone()));
    assert_eq!(e2.deadline, 0);
    assert_eq!(e2.status, EntryStatus::Pending);
    assert_eq!(e2.stroops, 0);

    // Round 2 at 2.00 USD/XLM.
    ctx.set_rate(2 * REFLECTOR_PRICE, NOW, 2 * REDSTONE_PRICE_8DP, NOW);
    let receipt2 = paid(ctx.purse().pay_run(&run_id, &vec![&ctx.env, 2u32]));
    assert_eq!(receipt2.rate.median_price, 200_000_000_000_000);
    assert_eq!(receipt2.paid_stroops, 150_000_000);
    assert_eq!(receipt2.paid_usd_cents, 3000);
    assert_eq!(receipt2.payouts.len(), 1);
    assert_eq!(receipt2.payouts.get(0).expect("p").entry_index, 2);
    assert_ne!(receipt1.rate, receipt2.rate);
    assert_ne!(receipt1.rate.median_price, receipt2.rate.median_price);

    // Balances and conservation.
    let debit = FUNDING - ctx.balance(&ctx.organizer);
    assert_eq!(debit, receipt1.paid_stroops + receipt2.paid_stroops);
    assert_eq!(debit, 850_000_000);
    assert_eq!(ctx.balance(&ctx.wallet_a), 500_000_000);
    assert_eq!(ctx.balance(&ctx.wallet_b), 200_000_000);
    assert_eq!(ctx.balance(&good), 150_000_000);
    assert_eq!(ctx.balance(&bad), 0);
    assert_eq!(ctx.balance(&ctx.purse), 0);
    let total = ctx.balance(&ctx.organizer)
        + ctx.balance(&ctx.wallet_a)
        + ctx.balance(&ctx.wallet_b)
        + ctx.balance(&good)
        + ctx.balance(&bad)
        + ctx.balance(&ctx.purse);
    assert_eq!(total, FUNDING);

    // Receipts: one per round, each with its own proof, in order.
    let run = ctx.purse().get_run(&run_id).expect("run");
    assert_eq!(run.status, RunStatus::Paid);
    assert_eq!(run.receipt.len(), 2);
    assert_eq!(run.receipt.get(0).expect("r0"), receipt1);
    assert_eq!(run.receipt.get(1).expect("r1"), receipt2);
    let sum_entry_stroops: i128 = (0..3u32)
        .map(|i| run.entries.get(i).expect("entry").stroops)
        .sum();
    assert_eq!(sum_entry_stroops, debit);

    // Earlier entries untouched by the second round.
    assert_eq!(run.entries.get(0).expect("e0"), e0_before);
    assert_eq!(run.entries.get(1).expect("e1"), e1_before);
    let e2 = run.entries.get(2).expect("e2");
    assert_eq!(e2.status, EntryStatus::Paid);
    assert_eq!(e2.stroops, 150_000_000);
}

#[test]
fn test_second_round_emits_receipt_event() {
    let ctx = setup();
    let bad = Address::generate(&ctx.env);
    let run_id = create_three_wallet_run(&ctx, &bad);
    paid(ctx.purse().pay_run(&run_id, &vec![&ctx.env, 0u32]));
    let receipt2 = paid(ctx.purse().pay_run(&run_id, &vec![&ctx.env, 1u32]));
    let ev = capture_events(&ctx);
    let expected = vec![
        &ctx.env,
        (
            ctx.purse.clone(),
            vec![
                &ctx.env,
                symbol_short!("receipt").into_val(&ctx.env),
                run_id.into_val(&ctx.env),
            ],
            receipt2.into_val(&ctx.env),
        ),
    ];
    assert_purse_events(&ctx, &ev, &expected);
}

#[test]
fn test_paying_already_paid_entry_fails() {
    let ctx = setup();
    let bad = Address::generate(&ctx.env);
    let run_id = create_three_wallet_run(&ctx, &bad);
    paid(ctx.purse().pay_run(&run_id, &vec![&ctx.env, 0u32, 1u32]));
    let organizer_after_first = ctx.balance(&ctx.organizer);

    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &vec![&ctx.env, 0u32])
        .is_err());
    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &vec![&ctx.env, 2u32, 1u32])
        .is_err());
    // Duplicate and out-of-range indices still fail on a part-paid run.
    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &vec![&ctx.env, 2u32, 2u32])
        .is_err());
    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &vec![&ctx.env, 3u32])
        .is_err());
    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &Vec::new(&ctx.env))
        .is_err());

    assert_eq!(ctx.balance(&ctx.organizer), organizer_after_first);
    assert_eq!(ctx.balance(&ctx.wallet_a), 500_000_000);
    let run = ctx.purse().get_run(&run_id).expect("run");
    assert_eq!(run.receipt.len(), 1);
    assert_eq!(run.entries.get(2).expect("e2").status, EntryStatus::Pending);

    // Once everything is paid, nothing can be paid again.
    paid(ctx.purse().pay_run(&run_id, &vec![&ctx.env, 2u32]));
    assert!(ctx
        .purse()
        .try_pay_run(&run_id, &vec![&ctx.env, 2u32])
        .is_err());
    assert_eq!(ctx.purse().get_run(&run_id).expect("run").receipt.len(), 2);
}

#[test]
fn test_set_destination_rejected_on_non_pending_entries() {
    let ctx = setup();
    let deadline = NOW + 100;
    let entries = vec![
        &ctx.env,
        wallet_entry(&ctx.env, "Paid", 100, &ctx.wallet_a),
        claim_entry(&ctx.env, "Held", 100, &ctx.claim_pub, deadline),
        claim_entry(&ctx.env, "Reclaimed", 100, &ctx.claim_pub, deadline),
        claim_entry(&ctx.env, "Claimed", 100, &ctx.claim_pub, deadline),
    ];
    let run_id = ctx.purse().create_run(
        &ctx.organizer,
        &String::from_str(&ctx.env, "States"),
        &entries,
    );
    paid(
        ctx.purse()
            .pay_run(&run_id, &vec![&ctx.env, 0u32, 1u32, 2u32, 3u32]),
    );

    // Entry 3 claimed, entry 2 reclaimed after the deadline passes for... claim first.
    let destination = Address::from_str(&ctx.env, FIXED_DESTINATION);
    let signature = sign_claim(&ctx.env, run_id, 3, &destination);
    ctx.purse().claim(&run_id, &3u32, &destination, &signature);
    ctx.advance_to(deadline + 1);
    ctx.purse().reclaim(&run_id, &2u32);

    let target = EntryDestination::Wallet(ctx.wallet_b.clone());
    for index in 0..4u32 {
        let before = ctx.purse().get_entry(&run_id, &index).expect("entry");
        assert!(ctx
            .purse()
            .try_set_destination(&run_id, &index, &target, &0u64)
            .is_err());
        assert_eq!(
            ctx.purse().get_entry(&run_id, &index).expect("entry"),
            before
        );
    }
    assert_eq!(
        ctx.purse().get_entry(&run_id, &0).expect("e0").status,
        EntryStatus::Paid
    );
    assert_eq!(
        ctx.purse().get_entry(&run_id, &1).expect("e1").status,
        EntryStatus::Held
    );
    assert_eq!(
        ctx.purse().get_entry(&run_id, &2).expect("e2").status,
        EntryStatus::Reclaimed
    );
    assert_eq!(
        ctx.purse().get_entry(&run_id, &3).expect("e3").status,
        EntryStatus::Claimed
    );
}

#[test]
fn test_set_destination_requires_organizer_and_valid_target() {
    let ctx = setup();
    let bad = Address::generate(&ctx.env);
    let run_id = create_three_wallet_run(&ctx, &bad);
    let target = EntryDestination::Wallet(ctx.wallet_b.clone());

    // A different signer is not the organizer.
    let non_organizer = Address::generate(&ctx.env);
    let invoke = MockAuthInvoke {
        contract: &ctx.purse,
        fn_name: "set_destination",
        args: (run_id, 2u32, target.clone(), 0u64).into_val(&ctx.env),
        sub_invokes: &[],
    };
    ctx.env.mock_auths(&[MockAuth {
        address: &non_organizer,
        invoke: &invoke,
    }]);
    assert!(ctx
        .purse()
        .try_set_destination(&run_id, &2u32, &target, &0u64)
        .is_err());
    // No auth at all.
    ctx.env.set_auths(&[]);
    assert!(ctx
        .purse()
        .try_set_destination(&run_id, &2u32, &target, &0u64)
        .is_err());
    assert_eq!(
        ctx.purse().get_entry(&run_id, &2).expect("e2").destination,
        EntryDestination::Wallet(bad.clone())
    );
    ctx.env.mock_all_auths();

    // Missing run / entry.
    assert!(ctx
        .purse()
        .try_set_destination(&99u64, &0u32, &target, &0u64)
        .is_err());
    assert!(ctx
        .purse()
        .try_set_destination(&run_id, &3u32, &target, &0u64)
        .is_err());

    // Wallet / Muxed must keep deadline 0.
    assert!(ctx
        .purse()
        .try_set_destination(&run_id, &2u32, &target, &(NOW + 10))
        .is_err());
    let muxed = EntryDestination::Muxed(ctx.muxed_base.clone(), 7);
    assert!(ctx
        .purse()
        .try_set_destination(&run_id, &2u32, &muxed, &1u64)
        .is_err());

    // Claim needs a future deadline.
    let claim = EntryDestination::Claim(ctx.claim_pub.clone());
    assert!(ctx
        .purse()
        .try_set_destination(&run_id, &2u32, &claim, &0u64)
        .is_err());
    assert!(ctx
        .purse()
        .try_set_destination(&run_id, &2u32, &claim, &NOW)
        .is_err());
    assert!(ctx
        .purse()
        .try_set_destination(&run_id, &2u32, &claim, &(NOW - 1))
        .is_err());
    let e2 = ctx.purse().get_entry(&run_id, &2).expect("e2");
    assert_eq!(e2.destination, EntryDestination::Wallet(bad.clone()));
    assert_eq!(e2.deadline, 0);

    // Valid switches: Muxed, then Claim with a future deadline, then back to Wallet.
    ctx.purse().set_destination(&run_id, &2u32, &muxed, &0u64);
    let e2 = ctx.purse().get_entry(&run_id, &2).expect("e2");
    assert_eq!(e2.destination, muxed);
    assert_eq!(e2.deadline, 0);
    ctx.purse()
        .set_destination(&run_id, &2u32, &claim, &(NOW + 1));
    let e2 = ctx.purse().get_entry(&run_id, &2).expect("e2");
    assert_eq!(e2.destination, claim);
    assert_eq!(e2.deadline, NOW + 1);
    ctx.purse().set_destination(&run_id, &2u32, &target, &0u64);
    let e2 = ctx.purse().get_entry(&run_id, &2).expect("e2");
    assert_eq!(e2.destination, target);
    assert_eq!(e2.deadline, 0);
    // Other fields untouched.
    assert_eq!(e2.usd_cents, 3000);
    assert_eq!(e2.status, EntryStatus::Pending);
}

#[test]
fn test_fixed_destination_to_claim_is_held_and_claimable_in_second_round() {
    let ctx = setup();
    let bad = Address::generate(&ctx.env);
    let run_id = create_three_wallet_run(&ctx, &bad);
    paid(ctx.purse().pay_run(&run_id, &vec![&ctx.env, 0u32, 1u32]));

    let deadline = NOW + 100;
    ctx.purse().set_destination(
        &run_id,
        &2u32,
        &EntryDestination::Claim(ctx.claim_pub.clone()),
        &deadline,
    );
    let receipt2 = paid(ctx.purse().pay_run(&run_id, &vec![&ctx.env, 2u32]));
    assert_eq!(
        receipt2.payouts.get(0).expect("p").status,
        EntryStatus::Held
    );
    assert_eq!(ctx.balance(&ctx.purse), 300_000_000);
    assert_eq!(ctx.balance(&ctx.organizer), FUNDING - 1_000_000_000);

    let destination = Address::from_str(&ctx.env, FIXED_DESTINATION);
    let signature = sign_claim(&ctx.env, run_id, 2, &destination);
    assert_eq!(
        ctx.purse().claim(&run_id, &2u32, &destination, &signature),
        300_000_000
    );
    assert_eq!(ctx.balance(&destination), 300_000_000);
    assert_eq!(ctx.balance(&ctx.purse), 0);
}

#[test]
fn test_refusal_on_second_round_keeps_earlier_payments() {
    let ctx = setup();
    let bad = Address::generate(&ctx.env);
    let good = Address::generate(&ctx.env);
    let run_id = create_three_wallet_run(&ctx, &bad);
    let receipt1 = paid(ctx.purse().pay_run(&run_id, &vec![&ctx.env, 0u32, 1u32]));
    ctx.purse().set_destination(
        &run_id,
        &2u32,
        &EntryDestination::Wallet(good.clone()),
        &0u64,
    );
    let organizer_before = ctx.balance(&ctx.organizer);

    ctx.set_rate(REFLECTOR_PRICE, NOW - 901, REDSTONE_PRICE_8DP, NOW);
    let outcome = ctx.purse().pay_run(&run_id, &vec![&ctx.env, 2u32]);
    let ev = capture_events(&ctx);
    let refusal = match outcome {
        PayOutcome::Refused(refusal) => refusal,
        PayOutcome::Paid(_) => panic!("expected refusal"),
    };
    assert_eq!(refusal.reason, RefusalReason::ReflectorStale);
    let expected = vec![
        &ctx.env,
        (
            ctx.purse.clone(),
            vec![
                &ctx.env,
                symbol_short!("refused").into_val(&ctx.env),
                run_id.into_val(&ctx.env),
            ],
            refusal.clone().into_val(&ctx.env),
        ),
    ];
    assert_purse_events(&ctx, &ev, &expected);

    let run = ctx.purse().get_run(&run_id).expect("run");
    assert_eq!(run.status, RunStatus::Paid);
    assert_eq!(run.receipt.len(), 1);
    assert_eq!(run.receipt.get(0).expect("r0"), receipt1);
    assert_eq!(run.refusals.len(), 1);
    assert_eq!(run.refusals.get(0).expect("refusal"), refusal);
    assert_eq!(run.entries.get(0).expect("e0").status, EntryStatus::Paid);
    assert_eq!(run.entries.get(0).expect("e0").stroops, 500_000_000);
    assert_eq!(run.entries.get(1).expect("e1").status, EntryStatus::Paid);
    assert_eq!(run.entries.get(1).expect("e1").stroops, 200_000_000);
    let e2 = run.entries.get(2).expect("e2");
    assert_eq!(e2.status, EntryStatus::Pending);
    assert_eq!(e2.stroops, 0);
    assert_eq!(e2.destination, EntryDestination::Wallet(good.clone()));
    assert_eq!(ctx.balance(&ctx.organizer), organizer_before);
    assert_eq!(ctx.balance(&ctx.wallet_a), 500_000_000);
    assert_eq!(ctx.balance(&ctx.wallet_b), 200_000_000);
    assert_eq!(ctx.balance(&good), 0);
    assert_eq!(ctx.balance(&ctx.purse), 0);

    // Fresh feed: the retry then pays the remaining entry.
    ctx.set_rate(REFLECTOR_PRICE, NOW, REDSTONE_PRICE_8DP, NOW);
    let receipt2 = paid(ctx.purse().pay_run(&run_id, &vec![&ctx.env, 2u32]));
    assert_eq!(receipt2.paid_stroops, 300_000_000);
    assert_eq!(ctx.purse().get_run(&run_id).expect("run").receipt.len(), 2);
    assert_eq!(ctx.balance(&good), 300_000_000);
}

#[test]
fn test_muxed_address_matches_the_sdk_strkey() {
    let env = Env::default();
    // Same vector as sampleWinners.walletB / muxed in deployments/testnet.json.
    let base = Address::from_str(
        &env,
        "GC4RGY6VW3IZ7MXVXWEZU5VD23LKNRFSNCYHL4KARBKKVCZ2FOC3Y7XJ",
    );
    assert_eq!(
        crate::muxed_address(&env, &base, 1).to_strkey(),
        String::from_str(
            &env,
            "MC4RGY6VW3IZ7MXVXWEZU5VD23LKNRFSNCYHL4KARBKKVCZ2FOC3YAAAAAAAAAAAAE7U2"
        )
    );
    // Round trip for the id extremes, on account and contract bases.
    let contract_base = Address::generate(&env);
    for id in [0, 1, 0x0102_0304_0506_0708, u64::MAX] {
        for b in [&base, &contract_base] {
            let muxed = crate::muxed_address(&env, b, id);
            assert_eq!(muxed.address(), b.clone());
            assert_eq!(muxed.id(), Some(id));
        }
    }
}

#[test]
fn test_muxed_payout_carries_the_id_in_the_transfer_event() {
    let ctx = setup();
    let entries = vec![
        &ctx.env,
        muxed_entry(&ctx.env, "Tomi", 2000, &ctx.muxed_base, 987_654_321),
    ];
    let run_id = ctx.purse().create_run(
        &ctx.organizer,
        &String::from_str(&ctx.env, "Muxed"),
        &entries,
    );
    ctx.purse().pay_run(&run_id, &vec![&ctx.env, 0u32]);

    let events = std::format!("{:?}", ctx.env.events().all().filter_by_contract(&ctx.sac));
    assert!(events.contains("to_muxed_id"), "{events}");
    assert!(events.contains("987654321"), "{events}");
    let entry = ctx.purse().get_entry(&run_id, &0).unwrap();
    assert_eq!(ctx.balance(&ctx.muxed_base), entry.stroops);
}

// ---------------------------------------------------------------------------
// Storage lifetime, at testnet's real settings.
// ---------------------------------------------------------------------------

const LEDGERS_PER_DAY: u32 = 17_280;

/// A context where new entries start at 7 days and can be kept 180 at most.
fn setup_testnet_storage() -> Ctx {
    let ctx = setup();
    ctx.env.ledger().with_mut(|l| {
        l.min_persistent_entry_ttl = 7 * LEDGERS_PER_DAY;
        l.max_entry_ttl = 180 * LEDGERS_PER_DAY;
    });
    ctx
}

/// Whole days the run and the contract's own settings have left.
fn days_left(ctx: &Ctx, run_id: u64) -> (u32, u32) {
    let run = ctx.env.as_contract(&ctx.purse, || {
        ctx.env
            .storage()
            .persistent()
            .get_ttl(&crate::DataKey::Run(run_id))
    });
    let contract = ctx.env.deployer().get_contract_instance_ttl(&ctx.purse);
    (run / LEDGERS_PER_DAY, contract / LEDGERS_PER_DAY)
}

fn assert_kept(ctx: &Ctx, run_id: u64, after: &str) {
    let (run, contract) = days_left(ctx, run_id);
    assert!(run >= 179, "{after}: run has {run} days left");
    assert!(
        contract >= 179,
        "{after}: contract has {contract} days left"
    );
}

/// Let time pass, with fresh prices at the end of it.
fn pass_days(ctx: &Ctx, days: u32) {
    ctx.env.ledger().with_mut(|l| {
        l.sequence_number += days * LEDGERS_PER_DAY;
        l.timestamp += u64::from(days) * 86_400;
    });
    let now = ctx.env.ledger().timestamp();
    ctx.set_rate(REFLECTOR_PRICE, now, REDSTONE_PRICE_8DP, now);
}

#[test]
fn test_every_write_keeps_the_run_and_the_contract_for_180_days() {
    let ctx = setup_testnet_storage();
    let entries = vec![
        &ctx.env,
        wallet_entry(&ctx.env, "Wallet", 1000, &ctx.wallet_a),
        claim_entry(&ctx.env, "Claims", 1000, &ctx.claim_pub, NOW + 90 * 86_400),
        wallet_entry(&ctx.env, "Address fixed later", 1000, &ctx.wallet_b),
        claim_entry(
            &ctx.env,
            "Never claims",
            1000,
            &ctx.claim_pub,
            NOW + 20 * 86_400,
        ),
        muxed_entry(&ctx.env, "Muxed", 1000, &ctx.muxed_base, 9),
    ];
    let name = String::from_str(&ctx.env, "Lifetime");
    let id = ctx.purse().create_run(&ctx.organizer, &name, &entries);
    assert_kept(&ctx, id, "create_run");

    pass_days(&ctx, 5);
    let fixed = EntryDestination::Wallet(ctx.wallet_a.clone());
    ctx.purse().set_destination(&id, &2, &fixed, &0);
    assert_kept(&ctx, id, "set_destination");

    pass_days(&ctx, 5);
    ctx.set_rate(REFLECTOR_PRICE, NOW, REDSTONE_PRICE_8DP, NOW);
    let refused = ctx.purse().pay_run(&id, &vec![&ctx.env, 0u32]);
    assert!(matches!(refused, PayOutcome::Refused(_)));
    assert_kept(&ctx, id, "refused pay_run");

    pass_days(&ctx, 5);
    ctx.purse().pay_run(&id, &vec![&ctx.env, 0u32, 1, 3]);
    assert_kept(&ctx, id, "pay_run, first round");

    pass_days(&ctx, 2);
    ctx.purse().pay_run(&id, &vec![&ctx.env, 2u32, 4]);
    assert_kept(&ctx, id, "pay_run, second round");

    pass_days(&ctx, 2);
    let winner = Address::generate(&ctx.env);
    let signature = sign_claim(&ctx.env, id, 1, &winner);
    ctx.purse().claim(&id, &1, &winner, &signature);
    assert_kept(&ctx, id, "claim");

    pass_days(&ctx, 2);
    ctx.purse().reclaim(&id, &3);
    assert_kept(&ctx, id, "reclaim");

    pass_days(&ctx, 5);
    ctx.purse().set_limits(&900, &21_600, &200);
    let (_, contract) = days_left(&ctx, id);
    assert!(
        contract >= 179,
        "set_limits: contract has {contract} days left"
    );
}

#[test]
fn test_batch_payment_keeps_the_run_for_180_days() {
    let ctx = setup_testnet_storage();
    let mut entries = Vec::new(&ctx.env);
    let mut indices = Vec::new(&ctx.env);
    for i in 0..20u32 {
        entries.push_back(wallet_entry(&ctx.env, "Winner", 1000, &ctx.wallet_a));
        indices.push_back(i);
    }
    let name = String::from_str(&ctx.env, "Batch");
    let id = ctx.purse().create_run(&ctx.organizer, &name, &entries);
    pass_days(&ctx, 5);
    // Recording 20 authorized payments uses up the test host's own budget. What a real
    // round can hold was measured on testnet, see docs/receipts.md.
    ctx.env.cost_estimate().budget().reset_unlimited();
    ctx.purse().pay_run(&id, &indices);
    assert_kept(&ctx, id, "pay_run, 20 winners");
}

#[test]
fn test_a_claim_on_the_last_day_still_finds_its_prize_stored() {
    // Nothing touches the run between payment and a claim 90 days later.
    let ctx = setup_testnet_storage();
    let deadline = NOW + 90 * 86_400;
    let entries = vec![
        &ctx.env,
        claim_entry(&ctx.env, "Late", 1000, &ctx.claim_pub, deadline),
    ];
    let name = String::from_str(&ctx.env, "Late claim");
    let id = ctx.purse().create_run(&ctx.organizer, &name, &entries);
    ctx.purse().pay_run(&id, &vec![&ctx.env, 0u32]);
    pass_days(&ctx, 90);
    let (run, contract) = days_left(&ctx, id);
    assert!(run >= 89 && contract >= 89, "{run} {contract}");
    let winner = Address::generate(&ctx.env);
    let signature = sign_claim(&ctx.env, id, 0, &winner);
    assert!(ctx.purse().claim(&id, &0, &winner, &signature) > 0);
}

#[test]
fn test_run_numbers_can_continue_from_an_earlier_contract() {
    let ctx = setup();
    let args = |first: u64| {
        (
            ctx.admin.clone(),
            ctx.reflector.clone(),
            ctx.redstone.clone(),
            ctx.sac.clone(),
            first,
        )
    };
    let replacement = PurseClient::new(&ctx.env, &ctx.env.register(Purse, args(1001)));
    let entries = vec![&ctx.env, wallet_entry(&ctx.env, "A", 1000, &ctx.wallet_a)];
    let name = String::from_str(&ctx.env, "First here");
    assert_eq!(
        replacement.create_run(&ctx.organizer, &name, &entries),
        1001
    );
    assert_eq!(
        replacement.create_run(&ctx.organizer, &name, &entries),
        1002
    );
    assert!(replacement.get_run(&1).is_none());
}

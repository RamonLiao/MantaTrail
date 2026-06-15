#[test_only]
module quantlab::artifact_tests;

use quantlab::artifact::{Self, Artifact};
use quantlab::workspace::{Self, Workspace, OwnerCap, MemberCap};
use std::string;
use sui::clock;
use sui::test_scenario as ts;

const OWNER: address = @0xA;
const ALICE: address = @0xB;

// === helpers ===

/// Returns a vector of `n` bytes, all `b`.
fun fill(n: u64, b: u8): vector<u8> {
    let mut v = vector[];
    let mut i = 0;
    while (i < n) { v.push_back(b); i = i + 1; };
    v
}

/// Create a workspace owned by OWNER and grant ALICE a MemberCap.
fun setup(scn: &mut ts::Scenario) {
    let clk = clock::create_for_testing(scn.ctx());
    workspace::create(string::utf8(b"alpha-lab"), &clk, scn.ctx());
    clk.destroy_for_testing();

    scn.next_tx(OWNER);
    let cap = scn.take_from_sender<OwnerCap>();
    let mut ws = scn.take_shared<Workspace>();
    workspace::grant_member(&cap, &mut ws, ALICE, scn.ctx());
    ts::return_shared(ws);
    scn.return_to_sender(cap);
}

/// Mint with ALICE's MemberCap using the given (kind, metadata-len, hash-len, blob-len).
fun mint_as_alice(
    scn: &mut ts::Scenario,
    kind: u8,
    meta_len: u64,
    hash_len: u64,
    blob_len: u64,
): Artifact {
    let mcap = scn.take_from_sender<MemberCap>();
    let clk = clock::create_for_testing(scn.ctx());
    let a = artifact::mint(
        &mcap,
        fill(blob_len, 0xBB),
        fill(hash_len, 0xAA),
        kind,
        string::utf8(fill(meta_len, 0x61)), // n × 'a'
        false,
        vector[],
        &clk,
        scn.ctx(),
    );
    clk.destroy_for_testing();
    scn.return_to_sender(mcap);
    a
}

// === happy path ===

#[test]
fun mint_derives_workspace_creator_and_freezes() {
    let mut scn = ts::begin(OWNER);
    setup(&mut scn);

    scn.next_tx(ALICE);
    let ws_id = {
        let ws = scn.take_shared<Workspace>();
        let id = object::id(&ws);
        ts::return_shared(ws);
        id
    };

    scn.next_tx(ALICE);
    {
        let a = mint_as_alice(&mut scn, artifact::kind_dataset(), 16, 32, 32);
        // workspace_id is derived from the cap, never user input.
        assert!(artifact::workspace_id(&a) == ws_id, 0);
        // creator is the actual signer (ALICE), not the cap field.
        assert!(artifact::creator(&a) == ALICE, 1);
        assert!(artifact::kind(&a) == artifact::kind_dataset(), 2);
        assert!(!artifact::encrypted(&a), 3);
        assert!(artifact::content_hash(&a).length() == 32, 4);
        transfer::public_freeze_object(a);
    };
    scn.end();
}

// === boundaries (monkey) ===

#[test]
fun mint_accepts_max_metadata_and_top_kind() {
    let mut scn = ts::begin(OWNER);
    setup(&mut scn);
    scn.next_tx(ALICE);
    {
        // metadata exactly 512 bytes and kind == KIND_MODEL (4) are both inclusive bounds.
        let a = mint_as_alice(&mut scn, artifact::kind_model(), 512, 32, 32);
        transfer::public_freeze_object(a);
    };
    scn.end();
}

// === failure: hash length ===

#[test]
#[expected_failure(abort_code = artifact::E_HASH_LENGTH)]
fun mint_rejects_short_hash() {
    let mut scn = ts::begin(OWNER);
    setup(&mut scn);
    scn.next_tx(ALICE);
    let a = mint_as_alice(&mut scn, artifact::kind_dataset(), 16, 31, 32);
    transfer::public_freeze_object(a); // unreachable
    abort
}

// === failure: blob id length ===

#[test]
#[expected_failure(abort_code = artifact::E_BLOB_ID_LENGTH)]
fun mint_rejects_long_blob_id() {
    let mut scn = ts::begin(OWNER);
    setup(&mut scn);
    scn.next_tx(ALICE);
    let a = mint_as_alice(&mut scn, artifact::kind_dataset(), 16, 32, 33);
    transfer::public_freeze_object(a); // unreachable
    abort
}

// === failure: metadata too long ===

#[test]
#[expected_failure(abort_code = artifact::E_METADATA_TOO_LONG)]
fun mint_rejects_oversized_metadata() {
    let mut scn = ts::begin(OWNER);
    setup(&mut scn);
    scn.next_tx(ALICE);
    let a = mint_as_alice(&mut scn, artifact::kind_dataset(), 513, 32, 32);
    transfer::public_freeze_object(a); // unreachable
    abort
}

// === failure: invalid kind ===

#[test]
#[expected_failure(abort_code = artifact::E_INVALID_KIND)]
fun mint_rejects_unknown_kind() {
    let mut scn = ts::begin(OWNER);
    setup(&mut scn);
    scn.next_tx(ALICE);
    let a = mint_as_alice(&mut scn, 5, 16, 32, 32); // 5 is past KIND_MODEL
    transfer::public_freeze_object(a); // unreachable
    abort
}

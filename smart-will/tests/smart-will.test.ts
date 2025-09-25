import { describe, expect, it, beforeEach } from "vitest";
import { Cl } from "@stacks/transactions";

const accounts = simnet.getAccounts();
const deployer = accounts.get("deployer")!;
const wallet1 = accounts.get("wallet_1")!;
const wallet2 = accounts.get("wallet_2")!;

describe("Smart Will Contract Tests", () => {

  describe("Contract Initialization and Basic Setup", () => {
    it("should initialize contract with correct constants", () => {
      const { result: nextWillId } = simnet.callReadOnlyFn(
        "smart-will",
        "get-next-will-id",
        [],
        deployer
      );
      expect(nextWillId).toBeUint(1);

      const { result: contractFee } = simnet.callReadOnlyFn(
        "smart-will",
        "get-contract-fee",
        [],
        deployer
      );
      expect(contractFee).toBeUint(1000000);
    });

    it("should verify user has no will initially", () => {
      const { result } = simnet.callReadOnlyFn(
        "smart-will",
        "has-will",
        [Cl.principal(wallet1)],
        deployer
      );
      expect(result).toBeBool(false);
    });
  });

  describe("Will Creation", () => {
    it("should successfully create a will without metadata", () => {
      const { result } = simnet.callPublicFn(
        "smart-will",
        "create-will",
        [Cl.none()],
        wallet1
      );
      expect(result).toBeOk(Cl.uint(1));

      // Verify will exists
      const { result: hasWill } = simnet.callReadOnlyFn(
        "smart-will",
        "has-will",
        [Cl.principal(wallet1)],
        deployer
      );
      expect(hasWill).toBeBool(true);

      // Check will details
      const { result: willDetails } = simnet.callReadOnlyFn(
        "smart-will",
        "get-will-details",
        [Cl.uint(1)],
        deployer
      );
      expect(willDetails).toBeSome(expect.any(Object));
      const willData = willDetails as any;
      expect(willData.value.data.creator).toEqual(Cl.principal(wallet1));
      expect(willData.value.data["is-active"]).toEqual(Cl.bool(true));
      expect(willData.value.data["total-stx-amount"]).toEqual(Cl.uint(0));
      expect(willData.value.data["beneficiary-count"]).toEqual(Cl.uint(0));
      expect(willData.value.data["is-executed"]).toEqual(Cl.bool(false));
      expect(willData.value.data["metadata-uri"]).toEqual(Cl.none());
    });

    it("should create will with metadata", () => {
      const metadata = "ipfs://QmTest123";
      const { result } = simnet.callPublicFn(
        "smart-will",
        "create-will",
        [Cl.some(Cl.stringAscii(metadata))],
        wallet1
      );
      expect(result).toBeOk(Cl.uint(1));

      const { result: willDetails } = simnet.callReadOnlyFn(
        "smart-will",
        "get-will-details",
        [Cl.uint(1)],
        deployer
      );
      expect(willDetails).toBeSome(expect.any(Object));
      const willData = willDetails as any;
      expect(willData.value.data.creator).toEqual(Cl.principal(wallet1));
      expect(willData.value.data["metadata-uri"]).toEqual(Cl.some(Cl.stringAscii(metadata)));
    });

    it("should prevent duplicate will creation", () => {
      // Create first will
      const { result: firstWill } = simnet.callPublicFn(
        "smart-will",
        "create-will",
        [Cl.none()],
        wallet1
      );
      expect(firstWill).toBeOk(Cl.uint(1));

      // Try to create second will
      const { result: secondWill } = simnet.callPublicFn(
        "smart-will",
        "create-will",
        [Cl.none()],
        wallet1
      );
      expect(secondWill).toBeErr(Cl.uint(409)); // ERR_ALREADY_EXISTS
    });

    it("should increment will ID for different users", () => {
      const { result: will1 } = simnet.callPublicFn(
        "smart-will",
        "create-will",
        [Cl.none()],
        wallet1
      );
      expect(will1).toBeOk(Cl.uint(1));

      const { result: will2 } = simnet.callPublicFn(
        "smart-will",
        "create-will",
        [Cl.none()],
        wallet2
      );
      expect(will2).toBeOk(Cl.uint(2));

      // Check next will ID
      const { result: nextId } = simnet.callReadOnlyFn(
        "smart-will",
        "get-next-will-id",
        [],
        deployer
      );
      expect(nextId).toBeUint(3);
    });
  });

  describe("Will Management", () => {
    beforeEach(() => {
      // Create a will for testing
      simnet.callPublicFn("smart-will", "create-will", [Cl.none()], wallet1);
    });

    it("should update will metadata", () => {
      const newMetadata = "ipfs://QmUpdated456";
      const { result } = simnet.callPublicFn(
        "smart-will",
        "update-will-metadata",
        [Cl.uint(1), Cl.some(Cl.stringAscii(newMetadata))],
        wallet1
      );
      expect(result).toBeOk(Cl.bool(true));

      const { result: willDetails } = simnet.callReadOnlyFn(
        "smart-will",
        "get-will-details",
        [Cl.uint(1)],
        deployer
      );
      const willData = willDetails as any;
      expect(willData.value.data["metadata-uri"]).toEqual(
        Cl.some(Cl.stringAscii(newMetadata))
      );
    });

    it("should prevent unauthorized metadata update", () => {
      const { result } = simnet.callPublicFn(
        "smart-will",
        "update-will-metadata",
        [Cl.uint(1), Cl.some(Cl.stringAscii("unauthorized"))],
        wallet2
      );
      expect(result).toBeErr(Cl.uint(401)); // ERR_UNAUTHORIZED
    });

    it("should toggle will status", () => {
      const { result } = simnet.callPublicFn(
        "smart-will",
        "toggle-will-status",
        [Cl.uint(1)],
        wallet1
      );
      expect(result).toBeOk(Cl.bool(false)); // Returns new status

      // Verify will is now inactive
      const { result: status } = simnet.callReadOnlyFn(
        "smart-will",
        "get-will-status",
        [Cl.uint(1)],
        deployer
      );
      expect(status).toBeOk(
        Cl.tuple({
          "is-active": Cl.bool(false),
          "is-executed": Cl.bool(false),
          "beneficiary-count": Cl.uint(0),
          "total-stx-amount": Cl.uint(0),
        })
      );
    });

    it("should deposit STX into will", () => {
      const depositAmount = 5000000; // 5 STX
      const { result } = simnet.callPublicFn(
        "smart-will",
        "deposit-stx",
        [Cl.uint(1), Cl.uint(depositAmount)],
        wallet1
      );
      expect(result).toBeOk(Cl.bool(true));

      // Verify balance updated
      const { result: status } = simnet.callReadOnlyFn(
        "smart-will",
        "get-will-status",
        [Cl.uint(1)],
        deployer
      );
      expect(status).toBeOk(
        Cl.tuple({
          "is-active": Cl.bool(true),
          "is-executed": Cl.bool(false),
          "beneficiary-count": Cl.uint(0),
          "total-stx-amount": Cl.uint(depositAmount),
        })
      );
    });

    it("should prevent deposit to inactive will", () => {
      // Deactivate will first
      simnet.callPublicFn("smart-will", "toggle-will-status", [Cl.uint(1)], wallet1);

      const { result } = simnet.callPublicFn(
        "smart-will",
        "deposit-stx",
        [Cl.uint(1), Cl.uint(1000000)],
        wallet1
      );
      expect(result).toBeErr(Cl.uint(411)); // ERR_WILL_NOT_READY
    });

    it("should prevent zero amount deposits", () => {
      const { result } = simnet.callPublicFn(
        "smart-will",
        "deposit-stx",
        [Cl.uint(1), Cl.uint(0)],
        wallet1
      );
      expect(result).toBeErr(Cl.uint(412)); // ERR_INSUFFICIENT_BALANCE
    });
  });

  describe("Read-Only Functions", () => {
    beforeEach(() => {
      simnet.callPublicFn("smart-will", "create-will", [Cl.none()], wallet1);
    });

    it("should get will owner", () => {
      const { result } = simnet.callReadOnlyFn(
        "smart-will",
        "get-will-owner",
        [Cl.uint(1)],
        deployer
      );
      expect(result).toBeSome(Cl.principal(wallet1));
    });

    it("should get user will ID", () => {
      const { result } = simnet.callReadOnlyFn(
        "smart-will",
        "get-user-will-id",
        [Cl.principal(wallet1)],
        deployer
      );
      expect(result).toBeSome(Cl.uint(1));
    });

    it("should return none for non-existent will details", () => {
      const { result } = simnet.callReadOnlyFn(
        "smart-will",
        "get-will-details",
        [Cl.uint(999)],
        deployer
      );
      expect(result).toBeNone();
    });

    it("should get will summary", () => {
      const { result } = simnet.callReadOnlyFn(
        "smart-will",
        "get-will-summary",
        [Cl.uint(1)],
        deployer
      );
      expect(result).toBeOk(expect.any(Object));
      const summaryData = result as any;
      expect(summaryData.value.data["beneficiary-count"]).toEqual(Cl.uint(0));
      expect(summaryData.value.data["total-percentage"]).toEqual(Cl.uint(0));
      expect(summaryData.value.data["time-lock-active"]).toEqual(Cl.bool(false));
      expect(summaryData.value.data["ready-for-execution"]).toEqual(Cl.bool(false));
      expect(summaryData.value.data["guardian-count"]).toEqual(Cl.uint(0));
      expect(summaryData.value.data["has-heartbeat"]).toEqual(Cl.bool(false));
      expect(summaryData.value.data["has-emergency-request"]).toEqual(Cl.bool(false));
    });

    it("should check if will is ready for execution", () => {
      const { result } = simnet.callReadOnlyFn(
        "smart-will",
        "is-will-ready-for-execution",
        [Cl.uint(1)],
        deployer
      );
      expect(result).toBeBool(false); // No beneficiaries yet
    });
  });
});

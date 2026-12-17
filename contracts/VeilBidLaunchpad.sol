// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, euint64, externalEuint8, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC7984} from "./interfaces/IERC7984.sol";

/// @title VeilBidLaunchpad
/// @notice Confidential Sealed-Bid Uniform-Price Launchpad & Institutional Dark Pool on BNB Chain (Zama FHEVM).
/// @dev All bid prices, bid sizes, escrow deposits, and losing orderbook buckets remain FHE-encrypted on-chain.
///      Clearing executes homomorphically across discrete price ticks; only 4 aggregate clearing metrics are
///      decrypted via Zama KMS threshold signatures (verified on-chain with `FHE.checkSignatures`).
///      Settlement uses branchless `FHE.select` so winners, pro-rata fills, and losers follow identical paths.
contract VeilBidLaunchpad is ZamaMultiChainConfig, ReentrancyGuard {
    uint8 public constant MIN_TICKS = 2;
    uint8 public constant MAX_TICKS = 16;
    uint64 public constant BPS_DENOMINATOR = 10_000;

    enum AuctionStatus {
        OPEN,
        CLEARING_PENDING,
        FINALIZED
    }

    struct CreateAuctionParams {
        address saleToken;
        address paymentToken;
        string name;
        string symbol;
        string metadataURI;
        uint64 totalLots;
        uint64 lotSize;
        uint64 maxLotsPerBid;
        uint64 minPrice;
        uint64 priceStep;
        uint8 numTicks;
        uint64 biddingDuration;
        bool allowlistEnabled;
        bool earlyCloseAllowed;
    }

    struct Auction {
        address issuer;
        IERC7984 saleToken;
        IERC7984 paymentToken;
        string name;
        string symbol;
        string metadataURI;
        uint64 totalLots;
        uint64 lotSize;
        uint64 maxLotsPerBid;
        uint64 minPrice;
        uint64 priceStep;
        uint8 numTicks;
        uint64 biddingStart;
        uint64 biddingEnd;
        bool allowlistEnabled;
        bool earlyCloseAllowed;
        AuctionStatus status;
        uint32 activeBidCount;
        uint32 claimedCount;
        bool proceedsClaimed;
        bool dustSwept;
        // Encrypted clearing outputs (marked publicly decryptable during computeClearing)
        euint8 encClearingTick;
        euint64 encTotalSold;
        euint64 encDemandAbove;
        euint64 encDemandAt;
        // Finalized plaintext clearing results (verified via FHE.checkSignatures)
        uint8 clearingTick;
        uint64 clearingPrice;
        uint64 totalSold;
        uint64 clearingFillBps;
        uint64 safeProceeds;
        uint64 unsoldLots;
        // Encrypted claim accumulators for mathematically exact rounding-dust settlement
        euint64 encActualClaimedLots;
        euint64 encActualClaimedProceeds;
    }

    struct AuctionView {
        uint256 auctionId;
        address issuer;
        address saleToken;
        address paymentToken;
        string name;
        string symbol;
        string metadataURI;
        uint64 totalLots;
        uint64 lotSize;
        uint64 maxLotsPerBid;
        uint64 minPrice;
        uint64 priceStep;
        uint8 numTicks;
        uint64 biddingStart;
        uint64 biddingEnd;
        bool allowlistEnabled;
        bool earlyCloseAllowed;
        AuctionStatus status;
        uint32 activeBidCount;
        uint32 claimedCount;
        bool proceedsClaimed;
        bool dustSwept;
        uint8 clearingTick;
        uint64 clearingPrice;
        uint64 totalSold;
        uint64 clearingFillBps;
        uint64 safeProceeds;
        uint64 unsoldLots;
    }

    struct SealedBid {
        euint8 tick;
        euint64 lots;
        euint64 deposit;
        euint64 claimedLots;
        euint64 claimedRefund;
        bool active;
        bool claimed;
    }

    uint256 private _nextAuctionId;
    mapping(uint256 auctionId => Auction) private _auctions;
    mapping(uint256 auctionId => mapping(uint8 tick => euint64)) private _tickDemand;
    mapping(uint256 auctionId => mapping(address bidder => SealedBid)) private _bids;
    mapping(uint256 auctionId => mapping(address account => bool)) private _allowlist;

    event AuctionCreated(
        uint256 indexed auctionId,
        address indexed issuer,
        address indexed saleToken,
        address paymentToken,
        uint64 totalLots,
        uint64 minPrice,
        uint64 priceStep,
        uint8 numTicks,
        uint64 biddingEnd,
        bool allowlistEnabled
    );
    event AllowlistUpdated(uint256 indexed auctionId, address indexed account, bool allowed);
    event SealedBidPlaced(uint256 indexed auctionId, address indexed bidder);
    event SealedBidCancelled(uint256 indexed auctionId, address indexed bidder);
    event ClearingComputed(
        uint256 indexed auctionId,
        bytes32 encClearingTickHandle,
        bytes32 encTotalSoldHandle,
        bytes32 encDemandAboveHandle,
        bytes32 encDemandAtHandle
    );
    event ClearingFinalized(
        uint256 indexed auctionId,
        uint8 clearingTick,
        uint64 clearingPrice,
        uint64 totalSold,
        uint64 clearingFillBps
    );
    event BidClaimed(uint256 indexed auctionId, address indexed bidder);
    event ProceedsClaimed(uint256 indexed auctionId, address indexed issuer, uint64 safeProceeds, uint64 unsoldLots);
    event RoundingDustSwept(uint256 indexed auctionId, address indexed issuer);

    error AuctionNotFound(uint256 auctionId);
    error InvalidAuctionParams();
    error InvalidStatus(AuctionStatus expected, AuctionStatus actual);
    error BiddingStillOpen();
    error BiddingClosed();
    error NotIssuer();
    error NotAllowlisted();
    error OperatorNotApproved(address token);
    error BidAlreadyActive();
    error NoActiveBid();
    error AlreadyClaimed();
    error InvalidClearingResult();
    error ProceedsAlreadyClaimed();
    error DustNotReady();
    error DustAlreadySwept();

    /// @notice Creates a new confidential sealed-bid launchpad or institutional dark-pool auction.
    function createAuction(CreateAuctionParams calldata params) external nonReentrant returns (uint256 auctionId) {
        if (
            params.saleToken == address(0) ||
            params.paymentToken == address(0) ||
            params.totalLots == 0 ||
            params.lotSize == 0 ||
            params.minPrice == 0 ||
            params.priceStep == 0 ||
            params.numTicks < MIN_TICKS ||
            params.numTicks > MAX_TICKS ||
            params.maxLotsPerBid == 0 ||
            params.maxLotsPerBid > params.totalLots ||
            params.biddingDuration == 0
        ) {
            revert InvalidAuctionParams();
        }

        uint256 maxPrice256 = uint256(params.minPrice) + uint256(params.numTicks - 1) * uint256(params.priceStep);
        if (maxPrice256 > type(uint64).max) revert InvalidAuctionParams();

        // Overflow-proof bounds for all FHE euint64 multiplications and cumulative sums
        uint256 totalSaleTokens256 = uint256(params.totalLots) * uint256(params.lotSize);
        if (totalSaleTokens256 > type(uint64).max) revert InvalidAuctionParams();
        if (uint256(params.maxLotsPerBid) * maxPrice256 > type(uint64).max) revert InvalidAuctionParams();
        if (uint256(params.totalLots) * maxPrice256 > type(uint64).max) revert InvalidAuctionParams();
        if (uint256(params.maxLotsPerBid) * uint256(BPS_DENOMINATOR) > type(uint64).max) revert InvalidAuctionParams();
        if (uint256(params.totalLots) > type(uint64).max / 100_000) revert InvalidAuctionParams();

        IERC7984 saleToken = IERC7984(params.saleToken);
        if (!saleToken.isOperator(msg.sender, address(this))) {
            revert OperatorNotApproved(params.saleToken);
        }

        auctionId = _nextAuctionId++;
        Auction storage a = _auctions[auctionId];
        a.issuer = msg.sender;
        a.saleToken = saleToken;
        a.paymentToken = IERC7984(params.paymentToken);
        a.name = params.name;
        a.symbol = params.symbol;
        a.metadataURI = params.metadataURI;
        a.totalLots = params.totalLots;
        a.lotSize = params.lotSize;
        a.maxLotsPerBid = params.maxLotsPerBid;
        a.minPrice = params.minPrice;
        a.priceStep = params.priceStep;
        a.numTicks = params.numTicks;
        a.biddingStart = uint64(block.timestamp);
        a.biddingEnd = uint64(block.timestamp) + params.biddingDuration;
        a.allowlistEnabled = params.allowlistEnabled;
        a.earlyCloseAllowed = params.earlyCloseAllowed;
        a.status = AuctionStatus.OPEN;

        // Pull confidential sale token supply into escrow
        euint64 encSupply = FHE.asEuint64(uint64(totalSaleTokens256));
        FHE.allowTransient(encSupply, params.saleToken);
        saleToken.confidentialTransferFrom(msg.sender, address(this), encSupply);

        emit AuctionCreated(
            auctionId,
            msg.sender,
            params.saleToken,
            params.paymentToken,
            params.totalLots,
            params.minPrice,
            params.priceStep,
            params.numTicks,
            a.biddingEnd,
            params.allowlistEnabled
        );
    }

    /// @notice Configures institutional dark-pool allowlist entries.
    function setAllowlist(uint256 auctionId, address[] calldata accounts, bool allowed) external {
        Auction storage a = _getAuction(auctionId);
        if (msg.sender != a.issuer) revert NotIssuer();
        for (uint256 i = 0; i < accounts.length; i++) {
            _allowlist[auctionId][accounts[i]] = allowed;
            emit AllowlistUpdated(auctionId, accounts[i], allowed);
        }
    }

    /// @notice Submits a sealed bid with encrypted price tick and encrypted lot quantity in a single atomic transaction.
    /// @dev Homomorphically validates tick range, lot cap, and exact ERC-7984 funding (blocking zero-balance exploits),
    ///      then updates every price-tick bucket uniformly to prevent gas or storage side-channel leakage.
    function placeBid(
        uint256 auctionId,
        externalEuint8 encryptedTick,
        externalEuint64 encryptedLots,
        bytes calldata inputProof
    ) external nonReentrant {
        Auction storage a = _getAuction(auctionId);
        if (a.status != AuctionStatus.OPEN) revert InvalidStatus(AuctionStatus.OPEN, a.status);
        if (block.timestamp >= a.biddingEnd) revert BiddingClosed();
        if (a.allowlistEnabled && !_allowlist[auctionId][msg.sender]) revert NotAllowlisted();

        SealedBid storage bid = _bids[auctionId][msg.sender];
        if (bid.active) revert BidAlreadyActive();
        if (!a.paymentToken.isOperator(msg.sender, address(this))) {
            revert OperatorNotApproved(address(a.paymentToken));
        }

        euint8 rawTick = FHE.fromExternal(encryptedTick, inputProof);
        euint64 rawLots = FHE.fromExternal(encryptedLots, inputProof);

        // Homomorphically clamp adversarial inputs before multiplying to eliminate uint64 overflow vectors
        ebool validTick = FHE.lt(rawTick, a.numTicks);
        ebool validLots = FHE.and(FHE.gt(rawLots, 0), FHE.le(rawLots, a.maxLotsPerBid));
        ebool validInputs = FHE.and(validTick, validLots);

        euint8 safeTick = FHE.select(validInputs, rawTick, FHE.asEuint8(0));
        euint64 safeLots = FHE.select(validInputs, rawLots, FHE.asEuint64(0));

        // Compute encrypted bid price & required cUSDC escrow deposit
        euint64 encPrice = FHE.add(FHE.asEuint64(a.minPrice), FHE.mul(FHE.asEuint64(safeTick), a.priceStep));
        euint64 encDeposit = FHE.mul(safeLots, encPrice);

        // Pull cUSDC into escrow and verify full payment homomorphically (ERC-7984 returns 0 on insufficient balance)
        FHE.allowTransient(encDeposit, address(a.paymentToken));
        euint64 actualTransferred = a.paymentToken.confidentialTransferFrom(msg.sender, address(this), encDeposit);

        ebool funded = FHE.and(FHE.eq(actualTransferred, encDeposit), FHE.gt(actualTransferred, 0));
        euint64 acceptedLots = FHE.select(funded, safeLots, FHE.asEuint64(0));
        euint64 acceptedDeposit = actualTransferred;

        // Uniformly accumulate into ALL tick buckets (constant work regardless of chosen tick)
        uint8 nTicks = a.numTicks;
        for (uint8 t = 0; t < nTicks; t++) {
            ebool isAtTick = FHE.eq(safeTick, t);
            euint64 delta = FHE.select(isAtTick, acceptedLots, FHE.asEuint64(0));
            euint64 updated = FHE.add(_tickDemand[auctionId][t], delta);
            _tickDemand[auctionId][t] = updated;
            FHE.allowThis(updated);
        }

        bid.tick = safeTick;
        bid.lots = acceptedLots;
        bid.deposit = acceptedDeposit;
        bid.active = true;
        bid.claimed = false;

        FHE.allowThis(bid.tick);
        FHE.allow(bid.tick, msg.sender);
        FHE.allowThis(bid.lots);
        FHE.allow(bid.lots, msg.sender);
        FHE.allowThis(bid.deposit);
        FHE.allow(bid.deposit, msg.sender);

        a.activeBidCount += 1;
        emit SealedBidPlaced(auctionId, msg.sender);
    }

    /// @notice Cancels an active sealed bid before bidding closes, uniformly reversing tick buckets and refunding cUSDC.
    function cancelBid(uint256 auctionId) external nonReentrant {
        Auction storage a = _getAuction(auctionId);
        if (a.status != AuctionStatus.OPEN) revert InvalidStatus(AuctionStatus.OPEN, a.status);
        if (block.timestamp >= a.biddingEnd) revert BiddingClosed();

        SealedBid storage bid = _bids[auctionId][msg.sender];
        if (!bid.active) revert NoActiveBid();

        euint8 prevTick = bid.tick;
        euint64 prevLots = bid.lots;
        euint64 prevDeposit = bid.deposit;

        uint8 nTicks = a.numTicks;
        for (uint8 t = 0; t < nTicks; t++) {
            ebool isAtTick = FHE.eq(prevTick, t);
            euint64 delta = FHE.select(isAtTick, prevLots, FHE.asEuint64(0));
            euint64 updated = FHE.sub(_tickDemand[auctionId][t], delta);
            _tickDemand[auctionId][t] = updated;
            FHE.allowThis(updated);
        }

        bid.active = false;
        bid.lots = FHE.asEuint64(0);
        bid.deposit = FHE.asEuint64(0);
        FHE.allowThis(bid.lots);
        FHE.allow(bid.lots, msg.sender);
        FHE.allowThis(bid.deposit);
        FHE.allow(bid.deposit, msg.sender);

        a.activeBidCount -= 1;

        FHE.allowTransient(prevDeposit, address(a.paymentToken));
        a.paymentToken.confidentialTransfer(msg.sender, prevDeposit);

        emit SealedBidCancelled(auctionId, msg.sender);
    }

    /// @notice Executes the homomorphic O(T) uniform-price clearing sweep across encrypted price buckets.
    /// @dev Marks ONLY 4 aggregate clearing metrics as publicly decryptable; individual bids & losing ticks stay encrypted.
    function computeClearing(uint256 auctionId) external {
        Auction storage a = _getAuction(auctionId);
        if (a.status != AuctionStatus.OPEN) revert InvalidStatus(AuctionStatus.OPEN, a.status);

        bool timeElapsed = block.timestamp >= a.biddingEnd;
        bool issuerEarlyClose = a.earlyCloseAllowed && msg.sender == a.issuer && a.activeBidCount > 0;
        if (!timeElapsed && !issuerEarlyClose) {
            revert BiddingStillOpen();
        }

        euint64 zero64 = FHE.asEuint64(0);
        euint64 supply = FHE.asEuint64(a.totalLots);

        euint8 clearingTick = FHE.asEuint8(0);
        ebool found = FHE.asEbool(false);
        euint64 cum = zero64;
        euint64 demandAbove = zero64;
        euint64 demandAt = zero64;

        // Sweep from highest price tick down to 0 to find the highest uniform clearing tick
        for (uint256 i = a.numTicks; i > 0; i--) {
            uint8 t = uint8(i - 1);
            euint64 prevCum = cum;
            euint64 bucket = _tickDemand[auctionId][t];
            cum = FHE.add(cum, bucket);

            ebool reached = FHE.ge(cum, supply);
            ebool isClearing = FHE.and(reached, FHE.not(found));

            clearingTick = FHE.select(isClearing, FHE.asEuint8(t), clearingTick);
            demandAbove = FHE.select(isClearing, prevCum, demandAbove);
            demandAt = FHE.select(isClearing, bucket, demandAt);
            found = FHE.or(found, reached);
        }

        euint64 totalSold = FHE.min(cum, supply);
        // Zero out marginal demand metrics if undersubscribed so no orderbook shape leaks
        demandAbove = FHE.select(found, demandAbove, zero64);
        demandAt = FHE.select(found, demandAt, zero64);

        a.encClearingTick = clearingTick;
        a.encTotalSold = totalSold;
        a.encDemandAbove = demandAbove;
        a.encDemandAt = demandAt;

        FHE.allowThis(clearingTick);
        FHE.allowThis(totalSold);
        FHE.allowThis(demandAbove);
        FHE.allowThis(demandAt);

        FHE.makePubliclyDecryptable(clearingTick);
        FHE.makePubliclyDecryptable(totalSold);
        FHE.makePubliclyDecryptable(demandAbove);
        FHE.makePubliclyDecryptable(demandAt);

        a.status = AuctionStatus.CLEARING_PENDING;

        emit ClearingComputed(
            auctionId,
            euint8.unwrap(clearingTick),
            euint64.unwrap(totalSold),
            euint64.unwrap(demandAbove),
            euint64.unwrap(demandAt)
        );
    }

    /// @notice Verifies Zama KMS threshold decryption signatures on-chain and finalizes uniform clearing parameters.
    function finalizeClearing(
        uint256 auctionId,
        bytes calldata abiEncodedCleartexts,
        bytes calldata decryptionProof
    ) external {
        Auction storage a = _getAuction(auctionId);
        if (a.status != AuctionStatus.CLEARING_PENDING) {
            revert InvalidStatus(AuctionStatus.CLEARING_PENDING, a.status);
        }

        bytes32[] memory handlesList = new bytes32[](4);
        handlesList[0] = euint8.unwrap(a.encClearingTick);
        handlesList[1] = euint64.unwrap(a.encTotalSold);
        handlesList[2] = euint64.unwrap(a.encDemandAbove);
        handlesList[3] = euint64.unwrap(a.encDemandAt);

        // Cryptographically verify KMS threshold signatures against storage-derived handles
        FHE.checkSignatures(handlesList, abiEncodedCleartexts, decryptionProof);

        (uint8 clearClearingTick, uint64 clearTotalSold, uint64 clearDemandAbove, uint64 clearDemandAt) = abi.decode(
            abiEncodedCleartexts,
            (uint8, uint64, uint64, uint64)
        );

        if (clearClearingTick >= a.numTicks || clearTotalSold > a.totalLots) {
            revert InvalidClearingResult();
        }

        uint64 clearingPrice = a.minPrice + uint64(clearClearingTick) * a.priceStep;
        uint64 fillBps;
        uint64 guaranteedSoldLots;

        if (clearTotalSold == 0) {
            fillBps = 0;
            guaranteedSoldLots = 0;
        } else if (clearDemandAt > 0) {
            if (clearDemandAbove > a.totalLots) revert InvalidClearingResult();
            uint64 remaining = a.totalLots - clearDemandAbove;
            uint256 rawBps = (uint256(remaining) * uint256(BPS_DENOMINATOR)) / uint256(clearDemandAt);
            fillBps = rawBps > BPS_DENOMINATOR ? BPS_DENOMINATOR : uint64(rawBps);

            // Guarantee solvency across per-bidder floor rounding: each bidder loses < 1 lot
            uint64 upperAtTick = uint64((uint256(clearDemandAt) * uint256(fillBps)) / uint256(BPS_DENOMINATOR));
            uint64 lowerAtTick = upperAtTick > a.activeBidCount ? upperAtTick - a.activeBidCount : 0;
            guaranteedSoldLots = clearDemandAbove + lowerAtTick;
        } else {
            fillBps = BPS_DENOMINATOR;
            guaranteedSoldLots = clearTotalSold;
        }

        a.clearingTick = clearClearingTick;
        a.clearingPrice = clearingPrice;
        a.totalSold = clearTotalSold;
        a.clearingFillBps = fillBps;
        a.safeProceeds = guaranteedSoldLots * clearingPrice;
        a.unsoldLots = a.totalLots - clearTotalSold;
        a.status = AuctionStatus.FINALIZED;

        emit ClearingFinalized(auctionId, clearClearingTick, clearingPrice, clearTotalSold, fillBps);
    }

    /// @notice Branchless confidential settlement for every bidder (winners, pro-rata fills, and losers).
    /// @dev Transfers encrypted sale tokens and encrypted cUSDC surplus/refund on an identical execution path.
    function claim(uint256 auctionId) external nonReentrant {
        Auction storage a = _getAuction(auctionId);
        if (a.status != AuctionStatus.FINALIZED) {
            revert InvalidStatus(AuctionStatus.FINALIZED, a.status);
        }

        SealedBid storage bid = _bids[auctionId][msg.sender];
        if (!bid.active) revert NoActiveBid();
        if (bid.claimed) revert AlreadyClaimed();

        bid.claimed = true;

        euint64 zero64 = FHE.asEuint64(0);
        ebool isAbove = FHE.gt(bid.tick, a.clearingTick);
        ebool isAt = FHE.eq(bid.tick, a.clearingTick);

        euint64 atTickLots = FHE.div(FHE.mul(bid.lots, a.clearingFillBps), BPS_DENOMINATOR);
        euint64 allocatedLots = FHE.select(isAbove, bid.lots, FHE.select(isAt, atTickLots, zero64));

        euint64 allocatedTokens = FHE.mul(allocatedLots, a.lotSize);
        euint64 cost = FHE.mul(allocatedLots, a.clearingPrice);
        ebool canCover = FHE.ge(bid.deposit, cost);
        euint64 refund = FHE.select(canCover, FHE.sub(bid.deposit, cost), zero64);

        bid.claimedLots = allocatedLots;
        bid.claimedRefund = refund;
        FHE.allowThis(allocatedLots);
        FHE.allow(allocatedLots, msg.sender);
        FHE.allowThis(refund);
        FHE.allow(refund, msg.sender);

        // Accumulate exact claimed figures for zero-dust issuer reconciliation
        a.encActualClaimedLots = FHE.add(a.encActualClaimedLots, allocatedLots);
        a.encActualClaimedProceeds = FHE.add(a.encActualClaimedProceeds, cost);
        FHE.allowThis(a.encActualClaimedLots);
        FHE.allowThis(a.encActualClaimedProceeds);
        a.claimedCount += 1;

        // Branchless confidential transfers of both allocation and refund
        FHE.allowTransient(allocatedTokens, address(a.saleToken));
        a.saleToken.confidentialTransfer(msg.sender, allocatedTokens);

        FHE.allowTransient(refund, address(a.paymentToken));
        a.paymentToken.confidentialTransfer(msg.sender, refund);

        emit BidClaimed(auctionId, msg.sender);
    }

    /// @notice Allows the issuer to immediately claim guaranteed proceeds (cUSDC) and unsold tokens after finalization.
    function claimProceeds(uint256 auctionId) external nonReentrant {
        Auction storage a = _getAuction(auctionId);
        if (msg.sender != a.issuer) revert NotIssuer();
        if (a.status != AuctionStatus.FINALIZED) {
            revert InvalidStatus(AuctionStatus.FINALIZED, a.status);
        }
        if (a.proceedsClaimed) revert ProceedsAlreadyClaimed();

        a.proceedsClaimed = true;

        if (a.safeProceeds > 0) {
            euint64 encProceeds = FHE.asEuint64(a.safeProceeds);
            FHE.allowTransient(encProceeds, address(a.paymentToken));
            a.paymentToken.confidentialTransfer(a.issuer, encProceeds);
        }

        if (a.unsoldLots > 0) {
            euint64 encUnsold = FHE.asEuint64(a.unsoldLots * a.lotSize);
            FHE.allowTransient(encUnsold, address(a.saleToken));
            a.saleToken.confidentialTransfer(a.issuer, encUnsold);
        }

        emit ProceedsClaimed(auctionId, a.issuer, a.safeProceeds, a.unsoldLots);
    }

    /// @notice Once all bidders have claimed, sweeps exact remaining pro-rata rounding dust to the issuer.
    function sweepRoundingDust(uint256 auctionId) external nonReentrant {
        Auction storage a = _getAuction(auctionId);
        if (msg.sender != a.issuer) revert NotIssuer();
        if (a.status != AuctionStatus.FINALIZED || !a.proceedsClaimed || a.claimedCount != a.activeBidCount) {
            revert DustNotReady();
        }
        if (a.dustSwept) revert DustAlreadySwept();

        a.dustSwept = true;

        euint64 zero64 = FHE.asEuint64(0);
        euint64 safeProc = FHE.asEuint64(a.safeProceeds);
        ebool hasProceedsDust = FHE.gt(a.encActualClaimedProceeds, safeProc);
        euint64 proceedsDust = FHE.select(hasProceedsDust, FHE.sub(a.encActualClaimedProceeds, safeProc), zero64);

        euint64 soldEnc = FHE.asEuint64(a.totalSold);
        ebool hasTokenDust = FHE.gt(soldEnc, a.encActualClaimedLots);
        euint64 unsoldLotsDust = FHE.select(hasTokenDust, FHE.sub(soldEnc, a.encActualClaimedLots), zero64);
        euint64 tokenDust = FHE.mul(unsoldLotsDust, a.lotSize);

        FHE.allowTransient(proceedsDust, address(a.paymentToken));
        a.paymentToken.confidentialTransfer(a.issuer, proceedsDust);

        FHE.allowTransient(tokenDust, address(a.saleToken));
        a.saleToken.confidentialTransfer(a.issuer, tokenDust);

        emit RoundingDustSwept(auctionId, a.issuer);
    }

    // -------------------------------------------------------------------------
    // View Helpers
    // -------------------------------------------------------------------------

    function getAuctionCount() external view returns (uint256) {
        return _nextAuctionId;
    }

    function getAuction(uint256 auctionId) external view returns (AuctionView memory) {
        Auction storage a = _getAuction(auctionId);
        return
            AuctionView({
                auctionId: auctionId,
                issuer: a.issuer,
                saleToken: address(a.saleToken),
                paymentToken: address(a.paymentToken),
                name: a.name,
                symbol: a.symbol,
                metadataURI: a.metadataURI,
                totalLots: a.totalLots,
                lotSize: a.lotSize,
                maxLotsPerBid: a.maxLotsPerBid,
                minPrice: a.minPrice,
                priceStep: a.priceStep,
                numTicks: a.numTicks,
                biddingStart: a.biddingStart,
                biddingEnd: a.biddingEnd,
                allowlistEnabled: a.allowlistEnabled,
                earlyCloseAllowed: a.earlyCloseAllowed,
                status: a.status,
                activeBidCount: a.activeBidCount,
                claimedCount: a.claimedCount,
                proceedsClaimed: a.proceedsClaimed,
                dustSwept: a.dustSwept,
                clearingTick: a.clearingTick,
                clearingPrice: a.clearingPrice,
                totalSold: a.totalSold,
                clearingFillBps: a.clearingFillBps,
                safeProceeds: a.safeProceeds,
                unsoldLots: a.unsoldLots
            });
    }

    function getClearingHandles(uint256 auctionId) external view returns (bytes32[4] memory handles) {
        Auction storage a = _getAuction(auctionId);
        handles[0] = euint8.unwrap(a.encClearingTick);
        handles[1] = euint64.unwrap(a.encTotalSold);
        handles[2] = euint64.unwrap(a.encDemandAbove);
        handles[3] = euint64.unwrap(a.encDemandAt);
    }

    function getUserBid(
        uint256 auctionId,
        address bidder
    )
        external
        view
        returns (
            bool active,
            bool claimed,
            euint8 tick,
            euint64 lots,
            euint64 deposit,
            euint64 claimedLots,
            euint64 claimedRefund
        )
    {
        _getAuction(auctionId);
        SealedBid storage bid = _bids[auctionId][bidder];
        return (bid.active, bid.claimed, bid.tick, bid.lots, bid.deposit, bid.claimedLots, bid.claimedRefund);
    }

    function getTickPrice(uint256 auctionId, uint8 tick) external view returns (uint64) {
        Auction storage a = _getAuction(auctionId);
        if (tick >= a.numTicks) revert InvalidAuctionParams();
        return a.minPrice + uint64(tick) * a.priceStep;
    }

    function isAllowlisted(uint256 auctionId, address account) external view returns (bool) {
        _getAuction(auctionId);
        return _allowlist[auctionId][account];
    }

    function _getAuction(uint256 auctionId) internal view returns (Auction storage) {
        if (auctionId >= _nextAuctionId) revert AuctionNotFound(auctionId);
        return _auctions[auctionId];
    }
}

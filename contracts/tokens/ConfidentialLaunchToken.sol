// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ERC165} from "@openzeppelin/contracts/utils/introspection/ERC165.sol";
import {IERC165} from "@openzeppelin/contracts/interfaces/IERC165.sol";
import {IERC7984} from "../interfaces/IERC7984.sol";

/// @title ConfidentialLaunchToken
/// @notice Production-grade ERC-7984 confidential fungible token on Zama FHEVM (BSC Testnet / Mainnet).
/// @dev Follows ERC-7984 silent zero-transfer semantics on insufficient balance to prevent balance probing.
contract ConfidentialLaunchToken is ZamaMultiChainConfig, ERC165, Ownable, IERC7984 {
    string private _name;
    string private _symbol;
    uint8 private immutable _decimals;

    euint64 private _totalSupply;
    mapping(address account => euint64) private _balances;
    mapping(address holder => mapping(address operator => uint48 until)) private _operators;

    error InvalidReceiver(address receiver);
    error InvalidSender(address sender);
    error UnauthorizedSpender(address holder, address spender);
    error UnauthorizedUseOfEncryptedAmount(euint64 amount, address caller);

    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        address initialOwner
    ) Ownable(initialOwner) {
        _name = name_;
        _symbol = symbol_;
        _decimals = decimals_;
    }

    function supportsInterface(bytes4 interfaceId) public view virtual override(ERC165, IERC165) returns (bool) {
        return interfaceId == type(IERC7984).interfaceId || super.supportsInterface(interfaceId);
    }

    function name() external view override returns (string memory) {
        return _name;
    }

    function symbol() external view override returns (string memory) {
        return _symbol;
    }

    function decimals() external view override returns (uint8) {
        return _decimals;
    }

    function confidentialTotalSupply() external view override returns (euint64) {
        return _totalSupply;
    }

    function confidentialBalanceOf(address account) external view override returns (euint64) {
        return _balances[account];
    }

    function isOperator(address holder, address spender) public view override returns (bool) {
        return holder == spender || block.timestamp <= _operators[holder][spender];
    }

    function setOperator(address operator, uint48 until) external override {
        _operators[msg.sender][operator] = until;
        emit OperatorSet(msg.sender, operator, until);
    }

    /// @notice Mints plaintext-known amount into an encrypted balance (used for token launches & testnet faucets).
    function mint(address to, uint64 amount) external onlyOwner returns (euint64 transferred) {
        if (to == address(0)) revert InvalidReceiver(address(0));
        euint64 encAmount = FHE.asEuint64(amount);
        transferred = _mint(to, encAmount);
    }

    function confidentialTransfer(
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external override returns (euint64) {
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        return _transfer(msg.sender, to, amount);
    }

    function confidentialTransfer(address to, euint64 amount) external override returns (euint64) {
        if (!FHE.isAllowed(amount, msg.sender)) {
            revert UnauthorizedUseOfEncryptedAmount(amount, msg.sender);
        }
        return _transfer(msg.sender, to, amount);
    }

    function confidentialTransferFrom(
        address from,
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external override returns (euint64) {
        if (!isOperator(from, msg.sender)) {
            revert UnauthorizedSpender(from, msg.sender);
        }
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        euint64 transferred = _transfer(from, to, amount);
        FHE.allowTransient(transferred, msg.sender);
        return transferred;
    }

    function confidentialTransferFrom(address from, address to, euint64 amount) external override returns (euint64) {
        if (!isOperator(from, msg.sender)) {
            revert UnauthorizedSpender(from, msg.sender);
        }
        if (!FHE.isAllowed(amount, msg.sender)) {
            revert UnauthorizedUseOfEncryptedAmount(amount, msg.sender);
        }
        euint64 transferred = _transfer(from, to, amount);
        FHE.allowTransient(transferred, msg.sender);
        return transferred;
    }

    function _mint(address to, euint64 amount) internal returns (euint64) {
        _totalSupply = FHE.add(_totalSupply, amount);
        FHE.allowThis(_totalSupply);

        euint64 newBalance = FHE.add(_balances[to], amount);
        _balances[to] = newBalance;
        FHE.allowThis(newBalance);
        FHE.allow(newBalance, to);

        FHE.allowThis(amount);
        FHE.allow(amount, to);
        emit ConfidentialTransfer(address(0), to, amount);
        return amount;
    }

    function _transfer(address from, address to, euint64 amount) internal returns (euint64 transferred) {
        if (from == address(0)) revert InvalidSender(address(0));
        if (to == address(0)) revert InvalidReceiver(address(0));

        euint64 senderBalance = _balances[from];
        ebool hasSufficient = FHE.ge(senderBalance, amount);
        transferred = FHE.select(hasSufficient, amount, FHE.asEuint64(0));

        euint64 newFromBalance = FHE.sub(senderBalance, transferred);
        _balances[from] = newFromBalance;
        FHE.allowThis(newFromBalance);
        FHE.allow(newFromBalance, from);

        euint64 newToBalance = FHE.add(_balances[to], transferred);
        _balances[to] = newToBalance;
        FHE.allowThis(newToBalance);
        FHE.allow(newToBalance, to);

        FHE.allowThis(transferred);
        FHE.allow(transferred, from);
        FHE.allow(transferred, to);

        emit ConfidentialTransfer(from, to, transferred);
    }
}

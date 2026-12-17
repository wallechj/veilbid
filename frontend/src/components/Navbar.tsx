import { Lock, Wallet } from 'lucide-react';
import { useAccount, useChainId, useConnect, useDisconnect, useSwitchChain } from 'wagmi';
import { BSC_TESTNET_CHAIN_ID } from '../config/contracts';

export type NavTab = 'auctions' | 'create' | 'vault' | 'architecture';
export type AppMode = 'sandbox' | 'testnet';

interface NavbarProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  mode: AppMode;
  onModeChange: (mode: AppMode) => void;
}

const NAV_ITEMS: { id: NavTab; label: string; mobileLabel: string }[] = [
  { id: 'auctions', label: 'Auctions', mobileLabel: 'Auctions' },
  { id: 'create', label: 'Create auction', mobileLabel: 'Create' },
  { id: 'vault', label: 'cUSDC vault', mobileLabel: 'Vault' },
  { id: 'architecture', label: 'FHE architecture', mobileLabel: 'FHE' },
];

export function Navbar({ activeTab, onTabChange, mode, onModeChange }: NavbarProps) {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();

  const wrongNetwork = isConnected && chainId !== BSC_TESTNET_CHAIN_ID;
  const shortAddr = address ? `${address.slice(0, 6)}...${address.slice(-4)}` : '';

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0a0b0d]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1380px] items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6">
        <div className="flex items-center gap-6 lg:gap-8">
          <button
            type="button"
            onClick={() => onTabChange('auctions')}
            className="interactive-control flex shrink-0 items-center gap-2 text-left focus:outline-none sm:gap-2.5"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[#f0b90b] text-[#0a0b0d]">
              <Lock className="h-4 w-4 stroke-[2.4]" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-[#f4f5f7] sm:text-xl">VeilBid</span>
          </button>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  className={`interactive-control type-body rounded-md px-3 py-1.5 font-medium ${
                    active ? 'bg-white/10 text-[#f4f5f7]' : 'text-[#9ca3af] hover:text-[#f4f5f7]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div
            role="radiogroup"
            aria-label="Execution mode"
            className="inline-flex rounded-md border border-white/12 bg-[#111318] p-0.5"
          >
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'sandbox'}
              onClick={() => onModeChange('sandbox')}
              className={`interactive-control type-sm whitespace-nowrap rounded px-2 py-1 font-medium sm:px-2.5 ${
                mode === 'sandbox' ? 'bg-[#f0b90b] text-[#0a0b0d]' : 'text-[#9ca3af] hover:text-[#f4f5f7]'
              }`}
            >
              <span className="sm:hidden">Demo</span>
              <span className="hidden sm:inline">Interactive demo</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'testnet'}
              onClick={() => onModeChange('testnet')}
              className={`interactive-control type-sm whitespace-nowrap rounded px-2 py-1 font-medium sm:px-2.5 ${
                mode === 'testnet' ? 'bg-[#f0b90b] text-[#0a0b0d]' : 'text-[#9ca3af] hover:text-[#f4f5f7]'
              }`}
            >
              <span className="sm:hidden">Testnet</span>
              <span className="hidden sm:inline">BSC Testnet</span>
            </button>
          </div>

          {wrongNetwork ? (
            <button
              type="button"
              onClick={() => switchChain({ chainId: BSC_TESTNET_CHAIN_ID })}
              className="interactive-control type-sm whitespace-nowrap rounded-md bg-[#ef4444] px-2.5 py-2 font-semibold text-white hover:opacity-90 sm:px-3.5"
            >
              <span className="sm:hidden">Switch BSC</span>
              <span className="hidden sm:inline">Switch to BSC Testnet</span>
            </button>
          ) : isConnected ? (
            <button
              type="button"
              onClick={() => disconnect()}
              className="interactive-control type-sm tabular flex items-center gap-1.5 whitespace-nowrap rounded-md border border-white/15 bg-[#111318] px-2.5 py-2 font-medium text-[#f4f5f7] hover:border-white/30 sm:gap-2 sm:px-3.5"
            >
              <Wallet className="h-4 w-4 text-[#f0b90b]" />
              <span>{shortAddr}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                const injectedConnector = connectors[0];
                if (injectedConnector) connect({ connector: injectedConnector });
              }}
              className="interactive-control type-sm flex items-center gap-1.5 whitespace-nowrap rounded-md bg-[#f4f5f7] px-2.5 py-2 font-semibold text-[#0a0b0d] hover:bg-white sm:gap-2 sm:px-3.5"
            >
              <Wallet className="h-4 w-4" />
              <span className="sm:hidden">Connect</span>
              <span className="hidden sm:inline">Connect wallet</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile navigation bar */}
      <nav aria-label="Mobile navigation" className="grid grid-cols-4 gap-1 border-t border-white/8 px-3 py-2 md:hidden">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={`interactive-control type-sm rounded-md px-2 py-1.5 text-center font-medium ${
                active ? 'bg-white/10 text-[#f4f5f7]' : 'text-[#9ca3af]'
              }`}
            >
              {item.mobileLabel}
            </button>
          );
        })}
      </nav>
    </header>
  );
}

import { useState } from 'react';
import { AuctionWorkspace } from './components/AuctionWorkspace';
import { ArchitectureView } from './components/ArchitectureView';
import { CreateAuctionView } from './components/CreateAuctionView';
import { CusdcVaultView } from './components/CusdcVaultView';
import { TestnetWorkspace } from './components/TestnetWorkspace';
import { Navbar, type AppMode, type NavTab } from './components/Navbar';
import { createInitialSandboxAuctions, type SimulatedAuction } from './lib/fheSimulator';

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('auctions');
  const [mode, setMode] = useState<AppMode>('sandbox');
  const [auctions, setAuctions] = useState<SimulatedAuction[]>(() => createInitialSandboxAuctions());
  const [selectedId, setSelectedId] = useState<number>(0);

  function handleUpdateAuction(updated: SimulatedAuction) {
    setAuctions((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
  }

  function handleCreatedAuction(created: SimulatedAuction) {
    setAuctions((prev) => [created, ...prev]);
    setSelectedId(created.id);
    setActiveTab('auctions');
  }

  function handleResetSandbox() {
    const fresh = createInitialSandboxAuctions();
    setAuctions(fresh);
    setSelectedId(fresh[0].id);
  }

  return (
    <div className="min-h-screen bg-[#0a0b0d] text-[#f4f5f7]">
      <Navbar activeTab={activeTab} onTabChange={setActiveTab} mode={mode} onModeChange={setMode} />

      {activeTab === 'auctions' && mode === 'testnet' && (
        <TestnetWorkspace selectedId={selectedId} onSelectAuction={setSelectedId} />
      )}

      {activeTab === 'auctions' && mode === 'sandbox' && (
        <AuctionWorkspace
          mode={mode}
          auctions={auctions}
          selectedId={selectedId}
          onSelectAuction={setSelectedId}
          onUpdateAuction={handleUpdateAuction}
          onResetSandbox={handleResetSandbox}
        />
      )}

      {activeTab === 'create' && (
        <CreateAuctionView
          mode={mode}
          nextId={auctions.length}
          onCreated={handleCreatedAuction}
        />
      )}

      {activeTab === 'vault' && <CusdcVaultView mode={mode} />}

      {activeTab === 'architecture' && <ArchitectureView />}

      <footer className="mt-12 border-t border-white/8 py-6">
        <div className="type-sm mx-auto flex max-w-[1380px] flex-col justify-between gap-2 px-4 text-[#9ca3af] sm:flex-row sm:px-6">
          <span>VeilBid · Confidential Sealed-Bid Launchpad & Dark Pool on BNB Chain</span>
          <span>Built with Zama Protocol FHEVM & ERC-7984 for BNB Privacy Hackathon (Season 6)</span>
        </div>
      </footer>
    </div>
  );
}
export default App;

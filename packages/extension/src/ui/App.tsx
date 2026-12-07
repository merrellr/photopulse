import { useState } from 'react';
import { ApplyPrompt } from './components/ApplyPrompt';
import { ControlsBar } from './components/ControlsBar';
import { GroupList } from './components/GroupList';
import { Header } from './components/Header';
import { HaltBanner } from './components/HaltBanner';
import { StartupModal } from './components/StartupModal';
import { TopTabs, type TabKey } from './components/TopTabs';
import { TrashBar } from './components/TrashBar';
import { TrashLogDrawer } from './components/TrashLogDrawer';
import { TuningDrawer } from './components/TuningDrawer';
import { VideosPlaceholder } from './components/VideosPlaceholder';
import { useEngine } from './engineContext';

export function App() {
  const { state } = useEngine();
  const [tab, setTab] = useState<TabKey>('ALL');
  const [drawer, setDrawer] = useState<'NONE' | 'TUNING' | 'LOG'>('NONE');

  if (state.phase === 'LOADING') return <div className="pp-loading" aria-busy="true" />;

  return (
    <div className="pp-app">
      <Header />
      <ControlsBar onOpenTuning={() => setDrawer('TUNING')} onOpenLog={() => setDrawer('LOG')} />
      <HaltBanner />
      <ApplyPrompt />
      <TopTabs value={tab} onChange={setTab} />
      <main className="pp-main">{tab === 'VIDEOS' ? <VideosPlaceholder /> : <GroupList tab={tab} />}</main>
      <TrashBar />
      {drawer === 'TUNING' && <TuningDrawer onClose={() => setDrawer('NONE')} />}
      {drawer === 'LOG' && <TrashLogDrawer onClose={() => setDrawer('NONE')} />}
      {state.phase === 'AWAITING_STARTUP' && <StartupModal />}
    </div>
  );
}

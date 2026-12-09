import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { CaptureOverlay } from './components/capture/CaptureOverlay';
import { PinPanel } from './components/capture/PinPanel';
import { BottomTabs } from './components/shell/BottomTabs';
import { BootOverlay } from './components/shell/BootOverlay';
import { Dock } from './components/shell/Dock';
import { NAV_ITEMS } from './components/shell/navItems';
import { OfflineBanner } from './components/shell/OfflineBanner';
import { ToastHost } from './components/shell/Toast';
import { TopBar, type ServiceStatus } from './components/shell/TopBar';
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts';
import { PinProvider } from './modules/capture/pinState';
import { DictionarySourceProvider } from './modules/packs/SourceContext';
import { RuntimeProvider, useRuntime } from './modules/runtime/RuntimeContext';
import { SettingsProvider } from './modules/settings/store';
import { UserDataProvider } from './modules/userdata/UserDataContext';
import { EntryPage } from './pages/EntryPage';
import { FeedbackPage } from './pages/FeedbackPage';
import { OriginPage } from './pages/OriginPage';
import { PacksPage } from './pages/PacksPage';
import { ReaderPage } from './pages/ReaderPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { WordbookPage } from './pages/WordbookPage';
import { OcrSpike } from './spike/OcrSpike';

export function App() {
  const navigate = useNavigate();

  useGlobalShortcuts({
    onNavigate: (index) => {
      const item = NAV_ITEMS[index];
      if (item) navigate(item.path);
    },
  });

  return (
    <>
      {/* 启动遮罩放在探测之前：离线冷启动时探测要等超时，遮罩先顶上 */}
      <BootOverlay />
      <ToastHost />
      <RuntimeProvider>
        <Shell />
      </RuntimeProvider>
    </>
  );
}

function Shell() {
  const runtime = useRuntime();
  const status: ServiceStatus = runtime.status === 'error' ? 'error' : runtime.online ? 'online' : 'offline';

  return (
    <DictionarySourceProvider source={runtime.source}>
      <UserDataProvider repo={runtime.repo}>
        <SettingsProvider>
          <PinProvider>
            <div className={runtime.online ? 'app-shell' : 'app-shell app-shell--offline'}>
              <TopBar status={status} onRetry={runtime.retry} />
              <OfflineBanner online={runtime.online} pending={runtime.pending} />

              <div className="app-body">
                <Dock />
                <main className="app-main">
                  <Routes>
                    <Route path="/" element={<SearchPage />} />
                    <Route path="/entry/:id" element={<EntryPage />} />
                    <Route path="/origin" element={<OriginPage />} />
                    <Route path="/reader" element={<ReaderPage />} />
                    <Route path="/wordbook" element={<WordbookPage />} />
                    <Route path="/packs" element={<PacksPage />} />
                    <Route path="/feedback" element={<FeedbackPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                    {import.meta.env.DEV ? <Route path="/spike/ocr" element={<OcrSpike />} /> : null}
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </main>
              </div>

              <BottomTabs />
              <CaptureOverlay />
              <PinPanel />
            </div>
          </PinProvider>
        </SettingsProvider>
      </UserDataProvider>
    </DictionarySourceProvider>
  );
}

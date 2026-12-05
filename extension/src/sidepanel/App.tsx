/**
 * Side panel root: header (brand + ka/en switch), tabs (Lessons / Help chat / Settings).
 * State: settings + progress from chrome.storage.local (shared/storage.ts), kept live via
 * storage.onChanged so a practice passed on the page ticks here at once.
 */
import { useEffect, useState } from 'react';
import { GraduationCap, LibraryBig, MessagesSquare, Settings2 } from 'lucide-react';
import { getLesson } from '../lessons';
import { DEFAULT_SETTINGS, getProgress, getSettings, saveSettings, type Progress, type Settings } from '../shared/storage';
import { Catalog } from './Catalog';
import { ChatTab } from './ChatTab';
import { LessonView } from './LessonView';
import { SettingsView } from './SettingsView';
import { s } from './strings';

type Tab = 'lessons' | 'chat' | 'settings';

export function App() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [progress, setProgress] = useState<Progress>({});
  const [tab, setTab] = useState<Tab>('lessons');
  const [openId, setOpenId] = useState<string | null>(null);
  const lang = settings.lang;

  useEffect(() => {
    void getSettings().then(setSettings);
    void getProgress().then(setProgress);
    const onChange = (ch: Record<string, chrome.storage.StorageChange>) => {
      if (ch.settings) void getSettings().then(setSettings);
      if (ch.progress) void getProgress().then(setProgress);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const lesson = openId ? getLesson(openId) : undefined;
  const tabs: Array<{ id: Tab; icon: typeof LibraryBig; label: string }> = [
    { id: 'lessons', icon: LibraryBig, label: s('tabLessons', lang) },
    { id: 'chat', icon: MessagesSquare, label: s('tabChat', lang) },
    { id: 'settings', icon: Settings2, label: s('tabSettings', lang) },
  ];

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="logo" aria-hidden="true">
            <GraduationCap size={18} />
          </span>
          <span>{s('brand', lang)}</span>
        </div>
        <div className="seg" role="group" aria-label={s('lang', lang)}>
          {(['ka', 'en'] as const).map((l) => (
            <button key={l} type="button" className={l === lang ? 'on' : ''} aria-pressed={l === lang} onClick={() => void saveSettings({ lang: l })}>
              {l === 'ka' ? 'ქარ' : 'EN'}
            </button>
          ))}
        </div>
      </header>

      <nav className="tabs" role="tablist">
        {tabs.map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            aria-label={label}
            title={label}
            className={`${tab === id ? 'on' : ''}${id === 'settings' ? ' iconOnly' : ''}`}
            onClick={() => setTab(id)}
          >
            <Icon size={16} aria-hidden="true" />
            {/* Settings is icon-only: three Georgian labels do not fit a 360px panel. */}
            {id === 'settings' ? null : label}
          </button>
        ))}
      </nav>

      <main className="body">
        {tab === 'lessons' &&
          (lesson ? (
            <LessonView lesson={lesson} lang={lang} progress={progress[lesson.id]} onBack={() => setOpenId(null)} />
          ) : (
            <Catalog lang={lang} progress={progress} onOpen={setOpenId} />
          ))}
        {tab === 'chat' && (
          <ChatTab
            lang={lang}
            onOpenLesson={(id) => {
              setOpenId(id);
              setTab('lessons');
            }}
          />
        )}
        {tab === 'settings' && <SettingsView settings={settings} lang={lang} />}
      </main>
    </div>
  );
}

import { Volume2, BookOpen, Languages, ArrowRight } from 'lucide-react';
import ToolUsageRules from './ToolUsageRules';
import React, { useState, useEffect } from 'react';
import { speakNaturally, stopNaturalSpeech } from '../../utils/naturalSpeech';
import { useSmartReader } from '@/src/hooks/useSmartReader';
import apiClient from '../../services/apiClient';

type TeacherAction = 'pronounce' | 'explain' | 'translate';

// Labels of the analysis card follow the right-hand (native) language.
const LANGUAGE_NAMES: Record<string, { ka: string; en: string }> = {
  English: { ka: 'ინგლისურად', en: 'English' },
  German: { ka: 'გერმანულად', en: 'German' },
  Spanish: { ka: 'ესპანურად', en: 'Spanish' },
  French: { ka: 'ფრანგულად', en: 'French' },
  Georgian: { ka: 'ქართულად', en: 'Georgian' },
  Ukrainian: { ka: 'უკრაინულად', en: 'Ukrainian' },
  Turkish: { ka: 'თურქულად', en: 'Turkish' },
  Armenian: { ka: 'სომხურად', en: 'Armenian' },
  Azerbaijani: { ka: 'აზერბაიჯანულად', en: 'Azerbaijani' },
};

function analysisLabels(nativeLang: string) {
  const ka = nativeLang === 'Georgian';
  const name = (lang: string) => (ka ? LANGUAGE_NAMES[lang]?.ka : LANGUAGE_NAMES[lang]?.en) ?? lang;
  return ka
    ? {
        button: 'შეჯამება და CEFR ანალიზი',
        explanationIn: (lang: string) => `ახსნა ${name(lang)}`,
        keyWords: 'მთავარი სიტყვები',
        showSource: (lang: string) => `ახსნა ${name(lang)}აც`,
        level: 'CEFR დონე',
      }
    : {
        button: 'Summarize & CEFR Analysis',
        explanationIn: (lang: string) => `Explanation in ${name(lang)}`,
        keyWords: 'Key words',
        showSource: (lang: string) => `Also show in ${name(lang)}`,
        level: 'CEFR Level',
      };
}

const SHOW_SOURCE_KEY = 'smartReader.showSourceExplanation';

export const SmartReader: React.FC = () => {
  useEffect(() => () => stopNaturalSpeech(), []);
  const {
    text,
    setText,
    learningLang,
    setLearningLang,
    nativeLang,
    setNativeLang,
    isPlaying,
    togglePlay,
    playbackSpeed,
    setPlaybackSpeed,
    selectedText,
    handleTextSelection,
    summary,
    cefrLevel,
    analysis,
    loadingAi,
    handleSummarize,
    isListening,
    startListening,
    recordingError,
    wordScores,
    teacherAdvice,
  } = useSmartReader('Learning a new language opens up doors to different cultures and ways of thinking.');

  const [popupPos, setPopupPos] = useState<{ x: number; y: number } | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionResponse, setActionResponse] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(true);
  useEffect(() => {
    try {
      if (window.localStorage.getItem(SHOW_SOURCE_KEY) === '0') setShowSource(false);
    } catch { /* storage blocked */ }
  }, []);
  const toggleShowSource = (value: boolean) => {
    setShowSource(value);
    try { window.localStorage.setItem(SHOW_SOURCE_KEY, value ? '1' : '0'); } catch { /* storage blocked */ }
  };
  const labels = analysisLabels(nativeLang);

  const onTextSelect = () => {
    handleTextSelection();
    const selection = window.getSelection();
    if (selection && selection.toString().trim().length > 0) {
      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      setPopupPos({
        x: rect.left + rect.width / 2,
        y: rect.top - 10
      });
    } else {
      setPopupPos(null);
    }
  };

  const handleAction = async (action: TeacherAction) => {
    setPopupPos(null);

    if (action === 'pronounce') {
      const locale = ({ English: 'en-US', Georgian: 'ka-GE', Spanish: 'es-ES', French: 'fr-FR', German: 'de-DE' } as Record<string, string>)[learningLang] ?? 'en-US';
      void speakNaturally(selectedText, locale, 0.9);
      return;
    }

    setActionLoading(true);
    setActionResponse(null);

    try {
      const endpoint = action === 'explain' ? '/language-teacher/explain' : '/language-teacher/translate';
      const { data } = await apiClient.post<{ explanation?: string; translation?: string }>(endpoint, {
        text,
        targetPhrase: selectedText,
        learningLanguage: learningLang,
        nativeLanguage: nativeLang,
      });
      setActionResponse(data.explanation || data.translation || 'No response.');
    } catch {
      setActionResponse('Error reaching AI Teacher service.');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 bg-slate-900 text-white rounded-2xl shadow-xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-2xl font-bold bg-gradient-to-r from-blue-400 to-indigo-400 bg-clip-text text-transparent">
            AI Smart Reader & Language Teacher
          </h2>
          <p className="text-xs text-slate-400">Interactive Reader, Karaoke Highlight & Pronunciation Coach</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-sm min-w-0 max-w-full">
          <select
            value={learningLang}
            onChange={(e) => setLearningLang(e.target.value)}
            className="min-h-[44px] bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm sm:text-xs text-slate-200 min-w-0 max-w-full"
          >
            <option value="English">English</option>
            <option value="German">German</option>
            <option value="Spanish">Español</option>
            <option value="French">Français</option>
          </select>

          <ArrowRight className="w-4 h-4 text-slate-500 shrink-0" aria-hidden />

          <select
            value={nativeLang}
            onChange={(e) => setNativeLang(e.target.value)}
            className="min-h-[44px] bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm sm:text-xs text-slate-200 min-w-0 max-w-full"
          >
            <option value="Georgian">ქართული</option>
            <option value="English">English</option>
            <option value="Ukrainian">Українська</option>
            <option value="Turkish">Türkçe</option>
            <option value="Armenian">Հայերեն</option>
            <option value="Azerbaijani">Azərbaycan</option>
          </select>
        </div>
      </div>

      <div className="space-y-3">
        {isListening && (
          <div className="flex items-center justify-center space-x-2">
            <div className="w-4 h-4 bg-red-500 rounded-full animate-pulse"></div>
            <p className="text-sm text-red-500">Recording...</p>
          </div>
        )}

        {recordingError && (
          <div className="bg-red-100 text-red-700 p-3 rounded-lg">
            <p>{recordingError}</p>
            <button
              onClick={startListening}
              className="mt-2 px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600"
            >
              Retry
            </button>
          </div>
        )}

        {wordScores.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-4">
            {wordScores.map((word, index) => (
              <span
                key={index}
                className={`px-2 py-1 rounded-lg text-sm ${
                  word.status === 'GREEN'
                    ? 'bg-green-500 text-white'
                    : word.status === 'YELLOW'
                    ? 'bg-yellow-500 text-black'
                    : 'bg-red-500 text-white'
                }`}
                title={word.feedback}
              >
                {word.word}
              </span>
            ))}
          </div>
        )}

        {loadingAi && (
          <div className="space-y-2">
            <div className="w-full h-6 bg-slate-700 rounded-lg animate-pulse"></div>
            <div className="w-3/4 h-6 bg-slate-700 rounded-lg animate-pulse"></div>
            <div className="w-1/2 h-6 bg-slate-700 rounded-lg animate-pulse"></div>
          </div>
        )}
        <button
          onClick={handleSummarize}
          className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition"
        >
          {labels.button}
        </button>

        {summary && (
          <div className="bg-slate-800 p-4 rounded-lg mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-indigo-300">
                {labels.explanationIn(analysis?.nativeLanguage ?? nativeLang)}
              </span>
              {cefrLevel && (
                <span
                  className={`inline-block px-3 py-1 text-sm font-semibold rounded-full ${
                    cefrLevel.startsWith('A')
                      ? 'bg-green-500 text-white'
                      : cefrLevel.startsWith('B')
                      ? 'bg-yellow-500 text-black'
                      : 'bg-red-500 text-white'
                  }`}
                >
                  {labels.level}: {cefrLevel}
                </span>
              )}
            </div>
            <p className="text-slate-100 leading-relaxed whitespace-pre-wrap">{summary}</p>

            {analysis && analysis.vocabulary.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-indigo-300">{labels.keyWords}</p>
                <ul className="space-y-1.5">
                  {analysis.vocabulary.map((item, i) => (
                    <li key={`${item.word}-${i}`} className="text-sm text-slate-200">
                      <span className="font-semibold text-white">{item.word}</span>
                      <span className="text-slate-500"> — </span>
                      <span className="text-indigo-200">{item.meaning}</span>
                      {item.explanation && <span className="block text-xs text-slate-400 mt-0.5">{item.explanation}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {analysis?.explanationSource && (
              <div className="border-t border-slate-700 pt-3 space-y-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showSource}
                    onChange={(e) => toggleShowSource(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  {labels.showSource(analysis.learningLanguage)}
                </label>
                {showSource && (
                  <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">{analysis.explanationSource}</p>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center space-x-4 mt-4">
          <button
            onClick={togglePlay}
            className={`px-4 py-2 rounded-lg ${
              isPlaying ? 'bg-red-600' : 'bg-green-600'
            } text-white hover:opacity-90 transition`}
          >
            {isPlaying ? 'Stop' : 'Play'}
          </button>
          <label className="text-slate-400">
            Speed:
            <input
              type="range"
              min="0.5"
              max="2.0"
              step="0.1"
              value={playbackSpeed}
              onChange={(e) => setPlaybackSpeed(parseFloat(e.target.value))}
              className="ml-2"
            />
          </label>
        </div>

        <ToolUsageRules toolKey="smart-reader" variant="compact" className="mb-3" dark />
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onMouseUp={onTextSelect}
          placeholder="Paste or type any text here..."
          className="w-full h-24 p-3 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-300 focus:outline-none focus:border-indigo-500"
        />

        {popupPos && (
          <div
            style={{ left: popupPos.x, top: popupPos.y }}
            className="fixed -translate-x-1/2 -translate-y-full z-50 bg-slate-800 text-white border border-indigo-500/50 shadow-2xl rounded-xl p-2 flex items-center space-x-2"
          >
            <button
              onClick={() => handleAction('pronounce')}
              className="px-2.5 py-1 text-xs bg-slate-700 hover:bg-indigo-600 rounded-lg transition-colors flex items-center space-x-1"
            >
              <Volume2 className="h-3.5 w-3.5 inline-block align-[-2px]" aria-hidden="true" /> <span>Pronounce</span>
            </button>
            <button
              onClick={() => handleAction('explain')}
              className="px-2.5 py-1 text-xs bg-slate-700 hover:bg-indigo-600 rounded-lg transition-colors flex items-center space-x-1"
            >
              <BookOpen className="h-3.5 w-3.5 inline-block align-[-2px]" aria-hidden="true" /> <span>Explain</span>
            </button>
            <button
              onClick={() => handleAction('translate')}
              className="px-2.5 py-1 text-xs bg-slate-700 hover:bg-indigo-600 rounded-lg transition-colors flex items-center space-x-1"
            >
              <Languages className="h-3.5 w-3.5 inline-block align-[-2px]" aria-hidden="true" /> <span>Translate</span>
            </button>
          </div>
        )}

        {(actionLoading || actionResponse || teacherAdvice) && (
          <div className="bg-slate-800/90 border border-indigo-500/30 p-5 rounded-xl space-y-2">
            <div className="flex items-center justify-between text-xs text-indigo-400 font-semibold">
              <span>AI Teacher Feedback</span>
              <button onClick={() => setActionResponse(null)} className="hover:text-white">✕</button>
            </div>
            {actionLoading ? (
              <p className="text-sm text-slate-400 animate-pulse">Analyzing context with Azure GPT-4o...</p>
            ) : (
              <div className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                {actionResponse || teacherAdvice}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default SmartReader;

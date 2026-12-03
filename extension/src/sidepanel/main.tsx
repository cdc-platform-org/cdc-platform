/** Side panel entry (chrome.sidePanel, React). UI: ./App.tsx. */
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);

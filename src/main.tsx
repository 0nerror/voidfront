import '@fontsource/saira-condensed/latin-500.css';
import '@fontsource/saira-condensed/latin-700.css';
import '@fontsource/saira-extra-condensed/latin-900.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/base.css';
import './styles/career.css';

createRoot(document.getElementById('root')!).render(<App />);

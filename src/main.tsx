import {StrictMode} from 'react';
import {createRoot, hydrateRoot} from 'react-dom/client';
import App from './App.tsx';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { LanguageProvider } from './context/LanguageContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { CompareLandingRoute, compareSlugFromPath } from './seo/CompareLandingRoute.tsx';
import './index.css';

const rootElement = document.getElementById('root')!;
const compareSlug = compareSlugFromPath(window.location.pathname);

if (compareSlug) {
  hydrateRoot(rootElement, <CompareLandingRoute competitor={compareSlug} />);
} else {
  createRoot(rootElement).render(
    <StrictMode>
      <ThemeProvider>
        <LanguageProvider>
          <ErrorBoundary>
            <App />
          </ErrorBoundary>
        </LanguageProvider>
      </ThemeProvider>
    </StrictMode>,
  );
}


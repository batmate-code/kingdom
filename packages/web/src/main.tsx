// Шрифты в сборке (автор 25.11): Forum — заголовки (вместо Trajan, его лицензия не даёт
// распространять файл), Cormorant SC — текст. Оба OFL, с кириллицей.
import '@fontsource/forum/400.css';
import '@fontsource/cormorant-sc/500.css';
import '@fontsource/cormorant-sc/600.css';
import '@fontsource/cormorant-sc/700.css';
import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { CardsPreview } from './CardsPreview';
import { closeOnPageHide, watchHosting } from './online/connect';
import { installLongPress } from './longPress';
import { inviteFrom } from './online/invite';
import { useGame } from './store';

/** Ошибка интерфейса — текст на экране вместо белой страницы. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        style={{
          padding: 24,
          fontFamily: 'system-ui',
          color: '#ece6f2',
          background: '#15121a',
          minHeight: '100vh',
        }}
      >
        <h2>Ошибка интерфейса</h2>
        <pre style={{ whiteSpace: 'pre-wrap' }}>{this.state.error.message}</pre>
        <button
          onClick={() => {
            useGame.getState().back();
            this.setState({ error: null });
          }}
        >
          ↶ Ход назад
        </button>{' '}
        <button
          onClick={() => {
            useGame.getState().reset();
            this.setState({ error: null });
          }}
        >
          Новая партия
        </button>
      </div>
    );
  }
}

// Онлайн: хост поднимает комнату, если в партии есть гости.
watchHosting();
installLongPress();
closeOnPageHide();
// Ссылку-приглашение вставили во вкладку с открытой игрой: меняется только фрагмент (#), страница
// сама не перезагружается — перезагрузим, чтобы войти гостем.
window.addEventListener('hashchange', () => {
  if (inviteFrom(window.location)) window.location.reload();
});

const root = document.getElementById('root');
if (!root) throw new Error('Не найден элемент #root');

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      {/* ?cards — согласование вёрстки карт персонажей. */}
      {new URLSearchParams(window.location.search).has('cards') ? <CardsPreview /> : <App />}
    </ErrorBoundary>
  </StrictMode>,
);

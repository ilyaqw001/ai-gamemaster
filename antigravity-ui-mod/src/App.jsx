import React, { useState, useEffect, useRef, useCallback } from 'react';
import ChatViewport from './components/ChatViewport';
import ImmersiveContainer from './components/ImmersiveContainer';
import { Terminal as TerminalIcon, Database, Eye, EyeOff, Save, Plus, X, Upload } from 'lucide-react';
import './index.css';

function App() {
  const [worldState, setWorldState] = useState(null);
  const [secrets, setSecrets] = useState([]);
  const [chatHistory, setChatHistory] = useState([]);
  const [devChatHistory, setDevChatHistory] = useState([]);
  const [optimisticMessages, setOptimisticMessages] = useState([]);
  const [widgetState, setWidgetState] = useState(null);
  const [activeWidgets, setActiveWidgets] = useState([]);
  const [sessionMode, setSessionMode] = useState('free_chat');
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const textareaRef = useRef(null);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(200, textareaRef.current.scrollHeight)}px`;
    }
  }, [inputText]);
  
  // Window hiding states
  const [showTerminal, setShowTerminal] = useState(true);
  const [showViewport, setShowViewport] = useState(true);
  const [showChat, setShowChat] = useState(true);

  // Resize width states
  const [terminalWidth, setTerminalWidth] = useState(380);
  const [chatWidth, setChatWidth] = useState(450);
  const [isResizingTerminal, setIsResizingTerminal] = useState(false);
  const [isResizingChat, setIsResizingChat] = useState(false);

  // Sessions management states
  const [showSessionsModal, setShowSessionsModal] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [activeSession, setActiveSession] = useState('default');
  const [newSessionName, setNewSessionName] = useState('');
  const [sessionSelected, setSessionSelected] = useState(false);
  
  useEffect(() => {
    const sse = new EventSource('http://localhost:3000/api/events');
    sse.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'state_update') {
          const payload = data.payload;
          setWorldState(payload.worldState);
          setChatHistory(payload.chatHistory);
          if (payload.devChatHistory) {
            setDevChatHistory(payload.devChatHistory);
          }
          setWidgetState(payload.widgetState);
          setActiveWidgets(payload.activeWidgets || []);
          setSecrets(payload.secrets);
          if (payload.sessionMode) {
            setSessionMode(payload.sessionMode);
          }
          if (payload.activeSession) {
            setActiveSession(payload.activeSession);
          }
        }
      } catch (err) {
        console.error("SSE parsing error:", err);
      }
    };
    
    return () => sse.close();
  }, []);

  // Filter out optimistic messages that have been successfully saved on the server
  useEffect(() => {
    const activeHistory = sessionMode === 'free_chat' ? devChatHistory : chatHistory;
    if (activeHistory.length > 0 && optimisticMessages.length > 0) {
      setOptimisticMessages(prev => 
        prev.filter(opt => !activeHistory.some(srv => srv.sender === opt.sender && srv.text === opt.text))
      );
    }
  }, [chatHistory, devChatHistory, sessionMode, optimisticMessages]);

  const handleSendMessage = async (text) => {
    const optMsg = {
      sender: 'player',
      text,
      timestamp: new Date().toISOString()
    };
    setOptimisticMessages(prev => [...prev, optMsg]);
    setIsLoading(true);
    try {
      await fetch('http://localhost:3000/api/chat/message', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text }),
      });
    } catch (err) {
      console.error("Error sending message:", err);
    } finally {
      setIsLoading(false);
      setOptimisticMessages([]);
    }
  };

  const handleDeleteMessage = async (timestamp) => {
    try {
      await fetch('http://localhost:3000/api/chat/delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ timestamp }),
      });
    } catch (err) {
      console.error("Error deleting message:", err);
    }
  };

  const handleEditMessage = async (timestamp, text) => {
    try {
      await fetch('http://localhost:3000/api/chat/edit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ timestamp, text }),
      });
    } catch (err) {
      console.error("Error editing message:", err);
    }
  };

  const handleToggleMode = async (targetMode) => {
    if (sessionMode === targetMode) return;
    setSessionMode(targetMode);
    try {
      await fetch('http://localhost:3000/api/mode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ mode: targetMode }),
      });
    } catch (err) {
      console.error("Error toggling mode:", err);
    }
  };

  const handleUpdateWidgets = useCallback(async (updatedWidgets) => {
    try {
      await fetch('http://localhost:3000/api/widgets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updatedWidgets),
      });
    } catch (err) {
      console.error("Error saving widgets:", err);
    }
  }, []);

  // Resize Handlers
  const startResizingTerminal = (e) => {
    e.preventDefault();
    setIsResizingTerminal(true);
    const startX = e.clientX;
    const startWidth = terminalWidth;

    const doDrag = (moveEvent) => {
      const newWidth = Math.max(250, Math.min(600, startWidth + (moveEvent.clientX - startX)));
      setTerminalWidth(newWidth);
    };

    const stopDrag = () => {
      setIsResizingTerminal(false);
      document.removeEventListener('mousemove', doDrag);
      document.removeEventListener('mouseup', stopDrag);
    };

    document.addEventListener('mousemove', doDrag);
    document.addEventListener('mouseup', stopDrag);
  };

  const startResizingChat = (e) => {
    e.preventDefault();
    setIsResizingChat(true);
    const startX = e.clientX;
    const startWidth = chatWidth;

    const doDrag = (moveEvent) => {
      const newWidth = Math.max(300, Math.min(700, startWidth - (moveEvent.clientX - startX)));
      setChatWidth(newWidth);
    };

    const stopDrag = () => {
      setIsResizingChat(false);
      document.removeEventListener('mousemove', doDrag);
      document.removeEventListener('mouseup', stopDrag);
    };

    document.addEventListener('mousemove', doDrag);
    document.addEventListener('mouseup', stopDrag);
  };

  // Sessions API Actions
  const fetchSessions = async () => {
    try {
      const res = await fetch('http://localhost:3000/api/sessions');
      if (res.ok) {
        const data = await res.json();
        setSessions(data.list || []);
        setActiveSession(data.active || 'default');
      }
    } catch (err) {
      console.error("Failed to load sessions list:", err);
    }
  };

  const handleSaveSession = async () => {
    if (!newSessionName.trim()) return;
    const name = newSessionName.trim();
    
    // Clear states first to avoid race conditions
    setWorldState(null);
    setChatHistory([]);
    setDevChatHistory([]);
    setOptimisticMessages([]);
    setWidgetState(null);
    setActiveWidgets([]);
    setSecrets([]);
    
    try {
      const res = await fetch('http://localhost:3000/api/sessions/new', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      });
      if (res.ok) {
        setNewSessionName('');
        setActiveSession(name);
        fetchSessions();
        setSessionSelected(true);
      }
    } catch (err) {
      console.error("Error creating session:", err);
    }
  };

  const handleLoadSession = async (name) => {
    // Clear states first to avoid race conditions
    setWorldState(null);
    setChatHistory([]);
    setDevChatHistory([]);
    setOptimisticMessages([]);
    setWidgetState(null);
    setActiveWidgets([]);
    setSecrets([]);
    
    try {
      const res = await fetch('http://localhost:3000/api/sessions/load', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      });
      if (res.ok) {
        setActiveSession(name);
        setShowSessionsModal(false);
        setSessionSelected(true);
      }
    } catch (err) {
      console.error("Error loading session:", err);
    }
  };

  const handleNewSessionButton = () => {
    const name = window.prompt("Введите название для новой вселенной (сессии):");
    if (!name || !name.trim()) return;
    const trimmedName = name.trim();
    
    // Clear states first to avoid race conditions
    setWorldState(null);
    setChatHistory([]);
    setDevChatHistory([]);
    setOptimisticMessages([]);
    setWidgetState(null);
    setActiveWidgets([]);
    setSecrets([]);
    
    fetch('http://localhost:3000/api/sessions/new', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: trimmedName })
    })
    .then(res => {
      if (res.ok) {
        setActiveSession(trimmedName);
      }
    })
    .catch(err => console.error("Error creating session:", err));
  };

  const handleLoreUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const text = evt.target.result;
      try {
        const res = await fetch('http://localhost:3000/api/sessions/lore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text })
        });
        if (res.ok) {
          alert(`База знаний для вселенной "${activeSession}" успешно загружена!`);
        }
      } catch (err) {
        console.error("Error uploading lore:", err);
      }
    };
    reader.readAsText(file);
  };

  // Trigger loading sessions on mount and modal open
  useEffect(() => {
    fetchSessions();
  }, [showSessionsModal]);

  // Calculate dynamic grid columns including resizer handles
  const getGridTemplateColumns = () => {
    const cols = [];
    if (showTerminal) {
      cols.push(`${terminalWidth}px`);
      if (showViewport) cols.push('8px');
    }
    if (showViewport) {
      cols.push('1fr');
      if (showChat) cols.push('8px');
    }
    if (showChat) {
      cols.push(`${chatWidth}px`);
    }
    return cols.join(' ') || '1fr';
  };

  if (!sessionSelected) {
    return (
      <div className="modal-overlay">
        <div className="sessions-modal" style={{ width: '480px', padding: '30px', border: '1px solid var(--accent-cyan)', boxShadow: '0 20px 50px rgba(0, 0, 0, 0.8), 0 0 30px rgba(56, 189, 248, 0.15)' }}>
          <div style={{ textAlign: 'center', marginBottom: '24px' }}>
            <h1 style={{ fontSize: '2rem', fontWeight: '800', background: 'linear-gradient(90deg, var(--accent-cyan), var(--accent-purple))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', margin: '0 0 8px 0', letterSpacing: '1px' }}>
              AI Gamemaster
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', margin: 0 }}>
              Выберите существующую вселенную или создайте новую для начала игры
            </p>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <h3 style={{ fontSize: '0.95rem', color: '#fff', margin: '0 0 12px 0', borderBottom: '1px solid var(--glass-border)', paddingBottom: '6px', fontWeight: '600' }}>
              Войти в существующий мир
            </h3>
            <div className="sessions-list" style={{ maxHeight: '160px', margin: '0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {sessions.length > 0 ? (
                sessions.map((name) => (
                  <div key={name} className="session-item" style={{ background: 'rgba(255,255,255,0.02)', padding: '10px 14px', border: '1px solid var(--glass-border)', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.85rem', fontFamily: 'Outfit, sans-serif', color: 'var(--text-primary)' }}>{name}</span>
                    <button 
                      className="session-btn" 
                      style={{ background: 'var(--accent-cyan)', color: '#080a0f', fontSize: '0.8rem', padding: '6px 14px', fontWeight: 'bold' }}
                      onClick={() => handleLoadSession(name)}
                    >
                      Войти
                    </button>
                  </div>
                ))
              ) : (
                <div style={{ textAlign: 'center', padding: '16px', color: 'var(--text-secondary)', fontStyle: 'italic', fontSize: '0.85rem' }}>
                  Нет созданных миров.
                </div>
              )}
            </div>
          </div>

          <div>
            <h3 style={{ fontSize: '0.95rem', color: '#fff', margin: '0 0 12px 0', borderBottom: '1px solid var(--glass-border)', paddingBottom: '6px', fontWeight: '600' }}>
              Создать новую вселенную
            </h3>
            <div className="session-input-wrapper" style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
              <input 
                className="chat-input" 
                style={{ flex: 1, padding: '8px 12px', fontSize: '0.85rem', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)', borderRadius: '8px', color: '#fff' }}
                placeholder="Имя новой вселенной..." 
                value={newSessionName}
                onChange={(e) => setNewSessionName(e.target.value)}
              />
              <button 
                className="session-btn" 
                style={{ background: 'var(--accent-purple)', padding: '8px 16px', fontSize: '0.85rem', borderRadius: '8px', fontWeight: 'bold' }}
                onClick={handleSaveSession}
              >
                Создать
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="layout-wrapper">
      {/* Top Header Navbar */}
      <div className="top-nav">
        <div className="nav-title">
          <Database size={20} /> AI Gamemaster 2.0
          <span style={{ fontSize: '0.8rem', color: 'var(--accent-purple)', fontWeight: '400', letterSpacing: '0.5px' }}>
            ({activeSession})
          </span>
          <span className={`mode-badge ${sessionMode === 'free_chat' ? 'free' : 'game'}`}>
            {sessionMode === 'free_chat' ? '🛠️ Разработка / Баги' : '🎮 Игра'}
          </span>
        </div>
        
        <div className="nav-controls">
          {/* Mode Switcher */}
          <div className="mode-toggle-container">
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginRight: '4px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Режим:</span>
            <button 
              className={`mode-toggle-btn ${sessionMode === 'game' ? 'active game' : ''}`}
              onClick={() => handleToggleMode('game')}
            >
              Игра
            </button>
            <button 
              className={`mode-toggle-btn ${sessionMode === 'free_chat' ? 'active dev' : ''}`}
              onClick={() => handleToggleMode('free_chat')}
            >
              Разработка / Баги
            </button>
          </div>

          {/* Hiding/Showing triggers */}
          <button 
            className={`nav-btn ${showTerminal ? 'active' : ''}`} 
            onClick={() => setShowTerminal(!showTerminal)}
          >
            {showTerminal ? <Eye size={14} /> : <EyeOff size={14} />}
            Терминал Мастера
          </button>
          
          <button 
            className={`nav-btn ${showViewport ? 'active' : ''}`} 
            onClick={() => setShowViewport(!showViewport)}
          >
            {showViewport ? <Eye size={14} /> : <EyeOff size={14} />}
            Область Вида
          </button>
          
          <button 
            className={`nav-btn ${showChat ? 'active' : ''}`} 
            onClick={() => setShowChat(!showChat)}
          >
            {showChat ? <Eye size={14} /> : <EyeOff size={14} />}
            Журнал
          </button>

          {/* New Session Button */}
          <button 
            className="nav-btn" 
            style={{ borderColor: 'var(--accent-green)', background: 'rgba(16, 185, 129, 0.05)', color: '#a7f3d0' }}
            onClick={handleNewSessionButton}
          >
            <Plus size={14} /> Новая сессия
          </button>

          {/* Session Trigger */}
          <button 
            className="nav-btn session-trigger" 
            onClick={() => setShowSessionsModal(true)}
          >
            <Save size={14} /> Вселенные
          </button>

          {/* Exit to selection screen */}
          <button 
            className="nav-btn" 
            onClick={() => setSessionSelected(false)}
            style={{ borderColor: 'var(--accent-red)', background: 'rgba(239, 68, 68, 0.05)', color: '#fca5a5' }}
          >
            Сменить мир
          </button>
        </div>
      </div>

      {/* Main Panels Grid Container */}
      <div 
        className="app-container"
        style={{ 
          gridTemplateColumns: getGridTemplateColumns()
        }}
      >
        {/* LEFT: GM Terminal */}
        {showTerminal && (
          <div className="glass-panel">
            <div className="panel-header">
              <h2><TerminalIcon size={16} /> Терминал Гейммастера</h2>
              <button className="panel-close-btn" onClick={() => setShowTerminal(false)} title="Скрыть панель">
                <X size={16} />
              </button>
            </div>
            
            <div className="terminal-content">
              {secrets && secrets.length > 0 ? (
                secrets.map((sec, idx) => (
                  <div key={idx} className="gm-secret-card">
                    <strong style={{ display: 'block', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      Секрет ({new Date(sec.timestamp).toLocaleTimeString()}):
                    </strong>
                    {sec.notes}
                    {sec.key_triggers && (
                      <div style={{ fontSize: '0.75rem', marginTop: '8px', opacity: 0.6 }}>
                        Триггеры: {sec.key_triggers.join(', ')}
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <div className="gm-secret-card">Нет скрытых заметок.</div>
              )}
              
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', marginTop: '10px' }}>
                <h2 style={{ color: 'var(--accent-green)', marginBottom: '12px' }}><Database size={16} /> Состояние Мира</h2>
                <pre className="state-viewer">
                  {JSON.stringify(worldState, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* Resizer Handle 1 */}
        {showTerminal && showViewport && (
          <div 
            className={`resize-handle ${isResizingTerminal ? 'resizing' : ''}`}
            onMouseDown={startResizingTerminal}
          />
        )}

        {/* MIDDLE: Immersive Viewport */}
        {showViewport && (
          <div className="glass-panel immersive-sandbox">
            <button 
              className="panel-close-btn" 
              style={{ position: 'absolute', top: '20px', right: '20px', zIndex: 10 }}
              onClick={() => setShowViewport(false)}
              title="Скрыть панель"
            >
              <X size={16} />
            </button>
            <ImmersiveContainer 
              key={activeSession} 
              widgetState={widgetState} 
              worldState={worldState} 
              activeWidgets={activeWidgets}
              onUpdateWidgets={handleUpdateWidgets}
            />
          </div>
        )}

        {/* Resizer Handle 2 */}
        {showViewport && showChat && (
          <div 
            className={`resize-handle ${isResizingChat ? 'resizing' : ''}`}
            onMouseDown={startResizingChat}
          />
        )}

        {/* RIGHT: Chat & Player Input */}
        {showChat && (
          <div className="glass-panel">
            <div className="panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                <button 
                  onClick={() => handleToggleMode('game')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: sessionMode === 'game' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                    fontWeight: 'bold',
                    fontSize: '0.95rem',
                    cursor: 'pointer',
                    padding: '4px 8px',
                    borderBottom: sessionMode === 'game' ? '2px solid var(--accent-cyan)' : '2px solid transparent',
                    transition: 'all 0.2s',
                    fontFamily: 'Outfit, sans-serif'
                  }}
                >
                  🎮 Игра
                </button>
                <button 
                  onClick={() => handleToggleMode('free_chat')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: sessionMode === 'free_chat' ? 'var(--accent-purple)' : 'var(--text-secondary)',
                    fontWeight: 'bold',
                    fontSize: '0.95rem',
                    cursor: 'pointer',
                    padding: '4px 8px',
                    borderBottom: sessionMode === 'free_chat' ? '2px solid var(--accent-purple)' : '2px solid transparent',
                    transition: 'all 0.2s',
                    fontFamily: 'Outfit, sans-serif'
                  }}
                >
                  🛠️ Разработка / Баги
                </button>
              </div>
              <button className="panel-close-btn" onClick={() => setShowChat(false)} title="Скрыть панель">
                <X size={16} />
              </button>
            </div>
            
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <ChatViewport 
                history={[...(sessionMode === 'free_chat' ? devChatHistory : chatHistory), ...optimisticMessages]} 
                onEditMessage={handleEditMessage}
                onDeleteMessage={handleDeleteMessage}
                isLoading={isLoading}
              />
            </div>
            <div className="chat-input-wrapper">
              <textarea 
                ref={textareaRef}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                className="chat-input" 
                disabled={isLoading}
                placeholder={isLoading ? "Ожидание ответа..." : (sessionMode === 'free_chat' ? "Обсудите сеттинг, спросите про предметы или код..." : "Что вы делаете дальше?...")} 
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !isLoading) {
                    e.preventDefault();
                    const val = inputText;
                    if (val.trim() === '') return;
                    handleSendMessage(val);
                    setInputText('');
                  }
                }}
                rows={1}
              />
            </div>
          </div>
        )}
      </div>

      {/* Save/Load Sessions Modal */}
      {showSessionsModal && (
        <div className="modal-overlay" onClick={() => setShowSessionsModal(false)}>
          <div className="sessions-modal" onClick={(e) => e.stopPropagation()}>
            <div className="panel-header">
              <h2 style={{ color: 'var(--accent-purple)' }}><Save size={18} /> Список Вселенных</h2>
              <button className="panel-close-btn" onClick={() => setShowSessionsModal(false)}>
                <X size={18} />
              </button>
            </div>
            
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', margin: '0 0 16px 0' }}>
              Переключайтесь между вашими мирами. Текущий мир автоматически сохраняет все изменения в реальном времени.
            </p>

            <div className="sessions-list">
              {sessions.length > 0 ? (
                sessions.map((name) => (
                  <div key={name} className="session-item">
                    <span>
                      {name} {name === activeSession && <strong style={{ color: 'var(--accent-cyan)' }}> (активна)</strong>}
                    </span>
                    <div className="session-item-actions">
                      {name !== activeSession && (
                        <button className="session-btn load" onClick={() => handleLoadSession(name)}>Войти</button>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-secondary)', fontStyle: 'italic', fontSize: '0.9rem' }}>
                  Нет созданных миров.
                </div>
              )}
            </div>

            <div className="session-input-wrapper" style={{ marginBottom: '20px' }}>
              <input 
                className="chat-input" 
                placeholder="Имя нового мира..." 
                value={newSessionName}
                onChange={(e) => setNewSessionName(e.target.value)}
              />
              <button className="session-btn" onClick={handleSaveSession}>Создать</button>
            </div>

            {/* Lore/RAG Upload Zone */}
            <div style={{ borderTop: '1px solid var(--glass-border)', paddingTop: '20px' }}>
              <h3 style={{ margin: '0 0 10px 0', fontSize: '0.95rem', color: 'var(--accent-cyan)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Upload size={16} /> База знаний (Лор)
              </h3>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', margin: '0 0 12px 0' }}>
                Загрузите текстовый файл (.txt) с описанием мира, лором или правилами. Модель GM будет использовать RAG для точного поиска контекста.
              </p>
              <div style={{ position: 'relative' }}>
                <input 
                  type="file" 
                  accept=".txt" 
                  onChange={handleLoreUpload} 
                  style={{ display: 'none' }} 
                  id="lore-file-input"
                />
                <button 
                  className="session-btn"
                  style={{ width: '100%', background: 'rgba(56, 189, 248, 0.08)', border: '1px dashed var(--accent-cyan)', color: 'var(--accent-cyan)' }}
                  onClick={() => document.getElementById('lore-file-input').click()}
                >
                  Выбрать файл .txt для загрузки
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;

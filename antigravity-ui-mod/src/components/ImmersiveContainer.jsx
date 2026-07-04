import React, { useState, useEffect, useCallback } from 'react';
import { MonitorPlay, AppWindow } from 'lucide-react';
import TimingSlider from './widgets/TimingSlider';
import CustomCodeRunner from './widgets/CustomCodeRunner';
import WindowFrame from './widgets/WindowFrame';

export default function ImmersiveContainer({ widgetState, worldState, activeWidgets, onUpdateWidgets }) {
  const [windows, setWindows] = useState([]);
  const [focusedWindow, setFocusedWindow] = useState(null);
  const [hasInitialized, setHasInitialized] = useState(false);

  // Initialize windows state from activeWidgets once loaded from backend
  useEffect(() => {
    if (activeWidgets && !hasInitialized) {
      const loadWidgets = async () => {
        const loaded = await Promise.all(activeWidgets.map(async (w) => {
          if (w.type === 'custom_code') {
            try {
              const res = await fetch(`http://localhost:3000/api/widgets/${w.id}/code`);
              if (res.ok) {
                const data = await res.json();
                return { ...w, code: data.code, minimized: false, closed: false };
              }
            } catch (e) {
              console.error("Failed to fetch existing widget code for", w.id);
            }
          }
          return { ...w, minimized: false, closed: false };
        }));
        setWindows(loaded);
        setHasInitialized(true);
      };
      loadWidgets();
    }
  }, [activeWidgets, hasInitialized]);

  // Synchronize local changes back to the backend
  useEffect(() => {
    if (hasInitialized) {
      onUpdateWidgets(windows);
    }
  }, [windows, hasInitialized, onUpdateWidgets]);

  // Sync with incoming widget state from backend
  useEffect(() => {
    if (widgetState && widgetState.widget_id) {
      const { widget_id, action, widget_type, description, config } = widgetState;
      
      if (action === 'remove') {
        setWindows(prev => prev.filter(w => w.id !== widget_id));
        setFocusedWindow(prev => prev === widget_id ? null : prev);
        return;
      }
      
      let title = 'Виджет';
      if (widget_type === 'custom_code') {
        title = description ? description.split('.')[0].split(',')[0].substring(0, 20) : 'Интерактив';
      } else if (widget_type === 'dynamic_qte') {
        title = 'Испытание QTE';
      }

      const updateDesktop = async () => {
        let code = '';
        if (widget_type === 'custom_code') {
          try {
            const res = await fetch(`http://localhost:3000/api/widgets/${widget_id}/code`);
            if (res.ok) {
              const data = await res.json();
              code = data.code;
            }
          } catch (e) {
            console.error("Failed to load widget code", e);
          }
        }
        
        setWindows(prev => {
          const exists = prev.find(w => w.id === widget_id);
          if (exists) {
            return prev.map(w => w.id === widget_id ? { 
              ...w, 
              code, 
              config, 
              minimized: false,
              closed: false 
            } : w);
          }
          return [...prev, {
            id: widget_id,
            type: widget_type,
            title,
            code,
            config: config || {},
            minimized: false,
            closed: false
          }];
        });
        setFocusedWindow(widget_id);
      };
      
      updateDesktop();
    }
  }, [widgetState]);

  const handleClose = (id) => {
    setWindows(prev => prev.map(w => w.id === id ? { ...w, closed: true } : w));
    if (focusedWindow === id) {
      setFocusedWindow(null);
    }
  };

  const handleMinimize = (id) => {
    setWindows(prev => prev.map(w => w.id === id ? { ...w, minimized: true } : w));
    if (focusedWindow === id) {
      setFocusedWindow(null);
    }
  };

  const handleRestore = (id) => {
    setWindows(prev => prev.map(w => w.id === id ? { ...w, minimized: false, closed: false } : w));
    setFocusedWindow(id);
  };

  const handleWidgetFinish = useCallback(async (result) => {
    console.log("Widget finished with result:", result);
    try {
      await fetch('http://localhost:3000/api/widget/callback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          event: "widget_finished",
          ...result
        }),
      });
    } catch (err) {
      console.error("Error sending widget callback:", err);
    }
  }, []);

  // Extract theme config from widgetState if available (looks for styling clues)
  const getThemeConfig = (win) => {
    const isCyber = widgetState?.description?.toLowerCase().includes('киберпанк') || widgetState?.description?.toLowerCase().includes('cyberpunk');
    const isMedieval = widgetState?.description?.toLowerCase().includes('средневековье') || widgetState?.description?.toLowerCase().includes('medieval') || widgetState?.description?.toLowerCase().includes('фэнтези');

    if (isCyber) {
      return {
        bg: 'rgba(10, 12, 22, 0.9)',
        border: '1px solid #00f0ff',
        headerBg: 'rgba(0, 240, 255, 0.1)',
        headerBorder: '1px solid rgba(0, 240, 255, 0.2)',
        textColor: '#00f0ff',
        buttonColor: '#00f0ff',
        shadowFocused: '0 0 25px rgba(0, 240, 255, 0.3)',
        fontFamily: "'Share Tech Mono', monospace"
      };
    }

    if (isMedieval) {
      return {
        bg: 'rgba(38, 28, 20, 0.95)',
        border: '2px solid #8c6d4f',
        headerBg: 'rgba(140, 109, 79, 0.2)',
        headerBorder: '1px solid rgba(140, 109, 79, 0.3)',
        textColor: '#d9b38c',
        buttonColor: '#d9b38c',
        shadowFocused: '0 0 20px rgba(140, 109, 79, 0.4)',
        fontFamily: "'Georgia', serif",
        borderRadius: '4px'
      };
    }

    // Default sleek neutral glass theme
    return {
      bg: 'rgba(20, 22, 30, 0.85)',
      border: '1px solid rgba(255, 255, 255, 0.12)',
      headerBg: 'rgba(255, 255, 255, 0.04)',
      headerBorder: '1px solid rgba(255, 255, 255, 0.08)',
      textColor: '#e2e8f0',
      buttonColor: 'rgba(255, 255, 255, 0.6)',
      shadowFocused: '0 0 20px rgba(255, 255, 255, 0.05)',
      fontFamily: 'sans-serif'
    };
  };

  return (
    <div style={{ 
      width: '100%', 
      height: '100%', 
      display: 'flex', 
      flexDirection: 'column', 
      position: 'relative',
      overflow: 'hidden',
      background: '#090a0f',
      backgroundImage: 'radial-gradient(circle at 50% 50%, #151722 0%, #090a0f 100%)'
    }}>
      {/* Desktop Header */}
      <h2 style={{ 
        position: 'absolute', 
        top: '20px', 
        left: '20px', 
        margin: 0, 
        color: '#94a3b8', 
        display: 'flex', 
        alignItems: 'center', 
        gap: '8px', 
        zIndex: 5,
        userSelect: 'none'
      }}>
        <MonitorPlay size={18} /> Область Вида
      </h2>
      
      {/* Windows Area */}
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        {/* Desktop Shortcuts / Icons */}
        <div style={{
          position: 'absolute',
          top: '70px',
          left: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          zIndex: 1,
          pointerEvents: 'auto'
        }}>
          {windows.map(win => (
            <div 
              key={win.id}
              onClick={() => handleRestore(win.id)}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                width: '80px',
                cursor: 'pointer',
                padding: '8px',
                borderRadius: '6px',
                background: 'rgba(255, 255, 255, 0.0)',
                transition: 'all 0.2s',
                textAlign: 'center',
                border: '1px solid transparent'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.0)';
                e.currentTarget.style.borderColor = 'transparent';
              }}
            >
              <div style={{
                width: '44px',
                height: '44px',
                borderRadius: '8px',
                background: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '6px',
                color: '#38bdf8',
                boxShadow: '0 4px 6px rgba(0,0,0,0.1)'
              }}>
                <AppWindow size={20} />
              </div>
              <span style={{
                fontSize: '10px',
                color: '#cbd5e1',
                textShadow: '0 1px 2px rgba(0,0,0,0.8)',
                fontWeight: '600',
                wordBreak: 'break-word',
                maxWidth: '100%',
                lineHeight: '1.2'
              }}>{win.title}</span>
            </div>
          ))}
        </div>

        {windows.length === 0 ? (
          <div style={{ 
            height: '100%', 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center',
            color: '#475569', 
            fontStyle: 'italic', 
            textAlign: 'center', 
            lineHeight: '1.6',
            userSelect: 'none'
          }}>
            Ожидание событий ИИ-Мастера...
            <br />
            <span style={{ fontSize: '0.8rem', opacity: 0.5 }}>
              Запросите создание интерактивного виджета в чате.
            </span>
          </div>
        ) : (
          windows.map((win) => {
            if (win.minimized || win.closed) return null;
            return (
              <WindowFrame
                key={win.id}
                id={win.id}
                title={win.title}
                isFocused={focusedWindow === win.id}
                onFocus={() => setFocusedWindow(win.id)}
                onClose={() => handleClose(win.id)}
                onMinimize={() => handleMinimize(win.id)}
                themeConfig={getThemeConfig(win)}
              >
                {win.type === 'dynamic_qte' ? (
                  <TimingSlider 
                    onFinish={handleWidgetFinish} 
                    speed={win.config.speed || 2} 
                    targetZone={win.config.target_zone || [40, 60]} 
                    requiredHits={win.config.required_hits || 3}
                  />
                ) : win.type === 'custom_code' ? (
                  <CustomCodeRunner 
                    code={win.code} 
                    onFinish={handleWidgetFinish}
                    worldState={worldState}
                  />
                ) : null}
              </WindowFrame>
            );
          })
        )}
      </div>

      {/* Taskbar / Dock Panel */}
      {windows.some(w => !w.closed) && (
        <div style={{
          height: '44px',
          background: 'rgba(15, 17, 26, 0.9)',
          borderTop: '1px solid rgba(255, 255, 255, 0.1)',
          display: 'flex',
          alignItems: 'center',
          padding: '0 16px',
          gap: '8px',
          zIndex: 200,
          boxShadow: '0 -4px 15px rgba(0, 0, 0, 0.5)'
        }}>
          {windows.filter(w => !w.closed).map((win) => {
            const isMin = win.minimized;
            const isFoc = focusedWindow === win.id && !isMin;
            
            return (
              <button
                key={win.id}
                onClick={() => isMin ? handleRestore(win.id) : (isFoc ? handleMinimize(win.id) : setFocusedWindow(win.id))}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  background: isFoc ? 'rgba(56, 189, 248, 0.2)' : (isMin ? 'rgba(0,0,0,0.3)' : 'rgba(255,255,255,0.04)'),
                  border: `1px solid ${isFoc ? '#38bdf8' : 'rgba(255,255,255,0.1)'}`,
                  borderRadius: '4px',
                  color: isMin ? '#64748b' : '#f8fafc',
                  cursor: 'pointer',
                  fontSize: '11px',
                  fontWeight: '600',
                  textTransform: 'uppercase',
                  letterSpacing: '1px',
                  transition: 'all 0.15s ease',
                  boxShadow: isFoc ? '0 0 10px rgba(56, 189, 248, 0.2)' : 'none'
                }}
              >
                <AppWindow size={12} style={{ color: isMin ? '#475569' : '#38bdf8' }} />
                <span>{win.title}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

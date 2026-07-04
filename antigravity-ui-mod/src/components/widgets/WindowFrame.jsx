import React, { useState, useRef, useEffect } from 'react';
import { Minus, Square, X, RotateCcw } from 'lucide-react';

export default function WindowFrame({ 
  id, 
  title, 
  onClose, 
  onMinimize, 
  isFocused, 
  onFocus,
  children,
  defaultWidth = 420,
  defaultHeight = 350,
  themeConfig = {} // Can pass colors/styles from the widget to adapt theme
}) {
  // Safe position offset calculation for string/hash IDs
  const getOffsetIndex = (strId) => {
    if (!strId) return 0;
    if (typeof strId === 'number') return strId % 5;
    let hash = 0;
    for (let i = 0; i < strId.length; i++) {
      hash = strId.charCodeAt(i) + ((hash << 5) - hash);
    }
    return Math.abs(hash) % 5;
  };

  const offsetIndex = getOffsetIndex(id);
  const [position, setPosition] = useState({ x: 50 + offsetIndex * 30, y: 50 + offsetIndex * 30 });
  const [size, setSize] = useState({ width: defaultWidth, height: defaultHeight });
  const [isMaximized, setIsMaximized] = useState(false);
  const [prevSize, setPrevSize] = useState({ width: defaultWidth, height: defaultHeight });
  const [prevPosition, setPrevPosition] = useState({ x: 50, y: 50 });
  
  const windowRef = useRef(null);
  const dragRef = useRef(null);

  // Dragging logic
  const handleMouseDown = (e) => {
    if (isMaximized) return;
    onFocus();
    
    const startX = e.clientX - position.x;
    const startY = e.clientY - position.y;

    const handleMouseMove = (moveEvent) => {
      setPosition({
        x: moveEvent.clientX - startX,
        y: moveEvent.clientY - startY
      });
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  // Resizing logic
  const handleResizeMouseDown = (e) => {
    e.stopPropagation();
    onFocus();
    
    const startWidth = size.width;
    const startHeight = size.height;
    const startX = e.clientX;
    const startY = e.clientY;

    const handleMouseMove = (moveEvent) => {
      const newWidth = Math.max(250, startWidth + (moveEvent.clientX - startX));
      const newHeight = Math.max(200, startHeight + (moveEvent.clientY - startY));
      setSize({ width: newWidth, height: newHeight });
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handleMaximize = () => {
    if (isMaximized) {
      setSize(prevSize);
      setPosition(prevPosition);
    } else {
      setPrevSize(size);
      setPrevPosition(position);
      setSize({ width: '100%', height: '100%' });
      setPosition({ x: 0, y: 0 });
    }
    setIsMaximized(!isMaximized);
  };

  // Base theme styles (cyberpunk, medieval, or default)
  // We can let the widget customize it via CSS variables passed in style
  const baseStyle = {
    position: 'absolute',
    left: isMaximized ? '0px' : `${position.x}px`,
    top: isMaximized ? '0px' : `${position.y}px`,
    width: isMaximized ? '100%' : `${size.width}px`,
    height: isMaximized ? '100%' : `${size.height}px`,
    zIndex: isFocused ? 100 : 10,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    transition: isMaximized ? 'all 0.15s ease' : 'none',
    
    // Themeable variables (defaults to glassmorphism)
    background: themeConfig.bg || 'rgba(15, 17, 26, 0.85)',
    border: themeConfig.border || '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: isMaximized ? '0px' : (themeConfig.borderRadius || '8px'),
    boxShadow: isFocused 
      ? (themeConfig.shadowFocused || '0 0 20px rgba(0,0,0,0.6), 0 0 10px rgba(255,255,255,0.1)') 
      : (themeConfig.shadow || '0 0 15px rgba(0,0,0,0.5)'),
    backdropFilter: 'blur(8px)',
  };

  const headerStyle = {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '8px 12px',
    background: themeConfig.headerBg || 'rgba(255, 255, 255, 0.05)',
    borderBottom: themeConfig.headerBorder || '1px solid rgba(255, 255, 255, 0.1)',
    cursor: isMaximized ? 'default' : 'grab',
    userSelect: 'none',
    color: themeConfig.textColor || '#fff',
  };

  const titleStyle = {
    fontSize: '12px',
    fontWeight: 'bold',
    fontFamily: themeConfig.fontFamily || 'sans-serif',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    maxWidth: '70%',
    textTransform: 'uppercase',
    letterSpacing: '1px'
  };

  const buttonRowStyle = {
    display: 'flex',
    gap: '6px',
    alignItems: 'center'
  };

  const winButtonStyle = {
    background: 'none',
    border: 'none',
    color: themeConfig.buttonColor || 'rgba(255, 255, 255, 0.6)',
    cursor: 'pointer',
    padding: '4px',
    borderRadius: '4px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'all 0.15s ease',
  };

  return (
    <div 
      ref={windowRef} 
      style={baseStyle} 
      onMouseDown={onFocus}
      className="custom-window-frame"
    >
      {/* Window Header */}
      <div 
        ref={dragRef} 
        style={headerStyle} 
        onMouseDown={handleMouseDown}
      >
        <span style={titleStyle}>{title || 'Виджет'}</span>
        <div style={buttonRowStyle}>
          <button 
            style={winButtonStyle} 
            onClick={(e) => { e.stopPropagation(); onMinimize(); }}
            title="Свернуть"
            onMouseEnter={(e) => e.target.style.background = 'rgba(255,255,255,0.1)'}
            onMouseLeave={(e) => e.target.style.background = 'none'}
          >
            <Minus size={12} />
          </button>
          <button 
            style={winButtonStyle} 
            onClick={(e) => { e.stopPropagation(); handleMaximize(); }}
            title={isMaximized ? "Восстановить размер" : "Развернуть"}
            onMouseEnter={(e) => e.target.style.background = 'rgba(255,255,255,0.1)'}
            onMouseLeave={(e) => e.target.style.background = 'none'}
          >
            {isMaximized ? <RotateCcw size={12} /> : <Square size={10} />}
          </button>
          <button 
            style={{ ...winButtonStyle, color: '#ef4444' }} 
            onClick={(e) => { e.stopPropagation(); onClose(); }}
            title="Закрыть"
            onMouseEnter={(e) => e.target.style.background = 'rgba(239,68,68,0.2)'}
            onMouseLeave={(e) => e.target.style.background = 'none'}
          >
            <X size={12} />
          </button>
        </div>
      </div>

      {/* Window Content */}
      <div style={{ flex: 1, position: 'relative', overflow: 'auto', display: 'flex', flexDirection: 'column' }}>
        {children}
      </div>

      {/* Resize handle (bottom right) */}
      {!isMaximized && (
        <div 
          onMouseDown={handleResizeMouseDown}
          style={{
            position: 'absolute',
            bottom: '0px',
            right: '0px',
            width: '12px',
            height: '12px',
            cursor: 'se-resize',
            zIndex: 1000,
            background: 'linear-gradient(135deg, transparent 40%, rgba(255,255,255,0.3) 100%)'
          }}
        />
      )}
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { Pencil, Trash, Check, X } from 'lucide-react';

export default function ChatViewport({ history = [], onEditMessage, onDeleteMessage, isLoading }) {
  const messagesEndRef = useRef(null);
  const [editingTimestamp, setEditingTimestamp] = useState(null);
  const [editText, setEditText] = useState('');

  const prevLengthRef = useRef(0);

  // Auto-scroll to bottom only when new messages are added or loading status starts
  useEffect(() => {
    if (history.length > prevLengthRef.current || isLoading) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
    prevLengthRef.current = history.length;
  }, [history, isLoading]);

  const startEdit = (msg) => {
    setEditingTimestamp(msg.timestamp);
    setEditText(msg.text);
  };

  const handleSave = (timestamp) => {
    if (editText.trim() === '') return;
    onEditMessage(timestamp, editText);
    setEditingTimestamp(null);
  };

  return (
    <div className="chat-viewport-container">
      <div className="chat-messages">
        {history.length > 0 ? (
          history.map((msg, i) => {
            if (msg.sender === 'system') {
              return (
                <div key={i} className="message-bubble system">
                  {msg.text}
                </div>
              );
            }

            const isEditing = editingTimestamp === msg.timestamp;

            return (
              <div 
                key={msg.timestamp || i} 
                className={`message-bubble ${msg.sender}`}
                style={{ position: 'relative' }}
              >
                <div className={`sender-label ${msg.sender}`}>
                  {msg.sender === 'player' ? 'Игрок' : msg.sender === 'assistant' ? 'Ассистент' : 'Гейммастер'}
                </div>

                {/* Inline Editing */}
                {isEditing ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%', marginTop: '4px' }}>
                    <textarea
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      style={{
                        width: '100%',
                        background: 'rgba(0,0,0,0.4)',
                        border: '1px solid var(--accent-cyan)',
                        borderRadius: '4px',
                        color: '#fff',
                        padding: '6px',
                        fontSize: '14px',
                        fontFamily: 'inherit',
                        resize: 'vertical',
                        outline: 'none'
                      }}
                      rows={Math.max(2, editText.split('\n').length)}
                    />
                    <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                      <button 
                        onClick={() => handleSave(msg.timestamp)}
                        style={{ background: 'rgba(0, 255, 102, 0.1)', border: '1px solid #00ff66', color: '#00ff66', padding: '3px 8px', borderRadius: '4px', cursor: 'pointer', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '3px' }}
                      >
                        <Check size={10} /> Сохранить
                      </button>
                      <button 
                        onClick={() => setEditingTimestamp(null)}
                        style={{ background: 'rgba(255, 255, 255, 0.05)', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', padding: '3px 8px', borderRadius: '4px', cursor: 'pointer', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '3px' }}
                      >
                        <X size={10} /> Отмена
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      {msg.text}
                    </div>

                    {/* Action Controls (Hover Buttons) */}
                    {msg.timestamp && (
                      <div className="message-actions">
                        <button 
                          onClick={() => startEdit(msg)} 
                          title="Редактировать"
                          className="msg-action-btn"
                        >
                          <Pencil size={12} />
                        </button>
                        <button 
                          onClick={() => onDeleteMessage(msg.timestamp)} 
                          title="Удалить"
                          className="msg-action-btn delete"
                        >
                          <Trash size={12} />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })
        ) : (
          <div style={{ textAlign: 'center', color: 'var(--text-secondary)', fontStyle: 'italic', marginTop: '20px', fontSize: '0.9rem' }}>
            История пуста. Напишите что-нибудь, чтобы начать приключение!
          </div>
        )}
        {isLoading && (
          <div className="message-bubble gm loading-bubble" style={{ alignSelf: 'flex-start' }}>
            <div className="sender-label gm">Гейммастер</div>
            <div className="typing-indicator">
              <span></span>
              <span></span>
              <span></span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>
    </div>
  );
}

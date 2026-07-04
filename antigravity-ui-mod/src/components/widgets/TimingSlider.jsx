import React, { useState, useEffect, useRef } from 'react';

export default function TimingSlider({ onFinish, speed = 2, targetZone = [40, 60], requiredHits = 3 }) {
  const [position, setPosition] = useState(0);
  const [hits, setHits] = useState(0);
  const [gameState, setGameState] = useState('playing'); // playing, success, failure
  
  const directionRef = useRef(1);
  const requestRef = useRef();
  const lastTimeRef = useRef(performance.now());

  useEffect(() => {
    const animate = (time) => {
      const delta = Math.min((time - lastTimeRef.current) / 16.67, 3); // Normalize to 60fps, cap delta to prevent huge jumps
      lastTimeRef.current = time;

      setPosition((prev) => {
        let nextPos = prev + (speed * directionRef.current * delta);
        if (nextPos >= 100) {
          directionRef.current = -1;
          return 100;
        }
        if (nextPos <= 0) {
          directionRef.current = 1;
          return 0;
        }
        return nextPos;
      });

      requestRef.current = requestAnimationFrame(animate);
    };

    if (gameState === 'playing') {
      lastTimeRef.current = performance.now();
      requestRef.current = requestAnimationFrame(animate);
    }

    return () => {
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current);
      }
    };
  }, [gameState, speed]);

  const handleAction = () => {
    if (gameState !== 'playing') return;

    if (position >= targetZone[0] && position <= targetZone[1]) {
      const newHits = hits + 1;
      setHits(newHits);
      if (newHits >= requiredHits) {
        setGameState('success');
        setTimeout(() => onFinish({ success: true, hits: newHits }), 1200);
      }
    } else {
      setGameState('failure');
      setTimeout(() => onFinish({ success: false, hits }), 1200);
    }
  };

  // Keyboard support (Spacebar)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        handleAction();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [position, gameState, hits]);

  return (
    <div className="qte-card">
      <div className="qte-header">
        <h3>УКЛОНЕНИЕ!</h3>
        <span className="qte-hits">ПОПАДАНИЯ: {hits} / {requiredHits}</span>
      </div>

      <div className="qte-track">
        {/* Target Zone */}
        <div 
          className="qte-target"
          style={{
            left: `${targetZone[0]}%`, 
            width: `${targetZone[1] - targetZone[0]}%`
          }} 
        />
        
        {/* Moving Indicator */}
        <div 
          className="qte-indicator"
          style={{ left: `${position}%` }} 
        />
      </div>

      <div className="qte-footer">
        <span className={`qte-status ${gameState}`}>
          {gameState === 'success' && 'УСПЕШНЫЙ УКЛОН!'}
          {gameState === 'failure' && 'ПРОВАЛ! ВАС ЗАВАЛИЛО!'}
          {gameState === 'playing' && 'НАЖМИТЕ ПРОБЕЛ ИЛИ КНОПКУ ДЕЙСТВИЯ'}
        </span>
      </div>

      <button 
        onClick={handleAction}
        className={`qte-button ${gameState}`}
        disabled={gameState !== 'playing'}
      >
        ДЕЙСТВИЕ
      </button>
    </div>
  );
}

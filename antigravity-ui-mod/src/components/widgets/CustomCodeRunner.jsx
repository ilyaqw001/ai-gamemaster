import React, { useState, useEffect, useRef } from 'react';
import * as Babel from '@babel/standalone';

export default function CustomCodeRunner({ code, onFinish, worldState }) {
  const [WidgetComponent, setWidgetComponent] = useState(null);
  const [error, setError] = useState(null);

  // Keep a ref of onFinish to prevent triggering the compilation effect when callback reference changes
  const onFinishRef = useRef(onFinish);
  useEffect(() => {
    onFinishRef.current = onFinish;
  }, [onFinish]);

  useEffect(() => {
    if (!code) return;
    
    try {
      // 1. Compile the JSX into pure JS with classic runtime to avoid import statements
      const compiled = Babel.transform(code, { 
        presets: [['react', { runtime: 'classic' }]] 
      }).code;
      
      // 2. Wrap it in a function that returns the default export.
      // The generated code often looks like:
      // const CreditWidget = () => { ... }
      // export default CreditWidget;
      
      // We will replace "export default" with "return" to extract the component.
      let executeCode = compiled.replace(/export\s+default\s+([a-zA-Z0-9_]+);?/, 'return $1;');
      
      // If there's no export default, just return the last declared variable (heuristic)
      if (executeCode === compiled) {
         executeCode += '\nreturn arguments[arguments.length - 1];'; 
      }

      // 3. Evaluate the code. We pass React and a wrapper for onFinish using the ref
      const factory = new Function('React', 'onFinish', executeCode);
      const Component = factory(React, (...args) => onFinishRef.current?.(...args));
      
      if (typeof Component === 'function' || (typeof Component === 'object' && Component.$$typeof)) {
        setWidgetComponent(() => Component);
        setError(null);
      } else {
        throw new Error("Code did not return a valid React component.");
      }
    } catch (err) {
      console.error("Custom widget evaluation error:", err);
      setError(err.toString());
    }
  }, [code]); // Only depend on code!

  if (error) {
    return (
      <div style={{ color: '#ff4444', padding: '20px', background: 'rgba(255,0,0,0.1)', border: '1px solid #ff4444', borderRadius: '8px', maxWidth: '80%' }}>
        <h3 style={{ marginTop: 0 }}>Widget Compilation Error</h3>
        <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: '12px' }}>{error}</pre>
      </div>
    );
  }

  if (!WidgetComponent) {
    return <div style={{ color: 'var(--text-secondary)' }}>Компиляция виджета...</div>;
  }

  const updateWorldState = async (patch) => {
    try {
      const response = await fetch('http://localhost:3000/api/state', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(patch),
      });
      return await response.json();
    } catch (err) {
      console.error("Error updating world state from widget:", err);
    }
  };

  return (
    <WidgetComponent 
      onFinish={onFinish} 
      worldState={worldState}
      updateWorldState={updateWorldState}
    />
  );
}

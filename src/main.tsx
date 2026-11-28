import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './theme.css';
import './phc.css';

createRoot(document.getElementById('root')!).render(<App />);

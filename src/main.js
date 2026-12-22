// Entry point: boots the game and shows a friendly message if WebGL is unavailable.
import './style.css';
import { Game } from './game/game.js';

function showBootError(text) {
  const box = document.getElementById('boot-error');
  const msg = document.getElementById('boot-error-text');
  if (msg && text) msg.textContent = text;
  box?.classList.remove('hidden');
}

try {
  const canvas = document.getElementById('scene');
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') || probe.getContext('webgl');
  if (!gl) {
    showBootError('Your browser could not create a WebGL scene. Enable hardware acceleration or try another browser (Chrome, Safari, Firefox or Edge).');
  } else {
    window.__game = new Game(canvas);
  }
} catch (err) {
  console.error('Supermarket Rush failed to start:', err);
  showBootError('Something went wrong while starting the 3D scene. Reload the page to try again.');
}

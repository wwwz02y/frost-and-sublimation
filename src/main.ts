import './style.css';
import { IceExperience } from './scene/IceExperience';

const canvas = document.getElementById('ice-canvas') as HTMLCanvasElement | null;
const controlsEl = document.getElementById('controls');
const hintEl = document.getElementById('hint');
const btnSound = document.getElementById('btn-sound');

if (!canvas) {
  throw new Error('Missing #ice-canvas element');
}

controlsEl?.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
});

const dismissHint = () => {
  if (hintEl && !hintEl.classList.contains('hidden')) {
    hintEl.classList.add('hidden');
  }
};

const experience = new IceExperience(canvas, {
  onFirstInteract: dismissHint
});

btnSound?.addEventListener('click', (e) => {
  e.stopPropagation();
  const muted = experience.audio.toggleMute();
  btnSound.classList.toggle('muted', muted);
  btnSound.setAttribute('aria-label', muted ? '开启声音' : '关闭声音');
  btnSound.setAttribute('title', muted ? '开启声音' : '关闭声音');
});

experience.start();

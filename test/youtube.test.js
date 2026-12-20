import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubeId } from '../server/model.js';

test('enlaces de YouTube: todas las formas habituales', () => {
  const id = 'dQw4w9WgXcQ';
  for (const url of [
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&list=PL123&t=42s`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?si=abc`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube.com/live/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
    id,
  ]) assert.equal(parseYouTubeId(url), id, url);
});

test('enlaces que no son de un vídeo', () => {
  for (const bad of ['', 'hola', 'https://vimeo.com/123', 'https://www.youtube.com/@canal', 'https://www.youtube.com/watch?v=corto', 'javascript:alert(1)']) {
    assert.equal(parseYouTubeId(bad), null, bad);
  }
});

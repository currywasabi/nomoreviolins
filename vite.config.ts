import { defineConfig } from 'vite';

// 상대 경로로 빌드 → GitHub Pages 하위 경로(/nomoreviolins/)나 어느 정적 호스팅에서도 동작
export default defineConfig({
  base: './',
});

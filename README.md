# Tamer Proje

A minimal Electron desktop application with a secure preload bridge and a
responsive starter interface.

## Run locally

```bash
npm install
npm start
```

## Project structure

```text
src/
├── main.js              Electron main process
├── preload.js           Safe bridge between Electron and the UI
└── renderer/
    ├── index.html       Application window
    ├── renderer.js      UI behavior
    └── styles.css       Application styles
```


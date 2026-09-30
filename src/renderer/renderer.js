const platform = document.querySelector('#platform');
const electronVersion = document.querySelector('#electron-version');
const chromeVersion = document.querySelector('#chrome-version');
const helloButton = document.querySelector('#hello-button');
const status = document.querySelector('#status');

platform.textContent = window.desktop.platform;
electronVersion.textContent = window.desktop.versions.electron;
chromeVersion.textContent = window.desktop.versions.chrome;

helloButton.addEventListener('click', () => {
  status.textContent = 'Everything is working ✓';
  helloButton.textContent = 'It works!';
});


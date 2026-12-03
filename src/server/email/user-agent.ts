/**
 * Navegador y sistema APROXIMADOS a partir del User-Agent, para el aviso de inicio de sesión. Solo devuelve textos fijos de
 * esta lista (nunca un trozo del User-Agent): lo que mande el navegador no puede colarse en el correo. Sin versión ni modelo.
 */
const OS: ReadonlyArray<[RegExp, string]> = [
  [/iPhone|iPod/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/CrOS/, "ChromeOS"],
  [/Windows NT|Windows Phone|Win64|Win32/, "Windows"],
  [/Macintosh|Mac OS X/, "macOS"],
  [/Linux|X11/, "Linux"],
];

const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/\bEdg(?:e|A|iOS)?\//, "Edge"],
  [/\bOPR\/|\bOpera\b/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/\bFirefox\/|\bFxiOS\//, "Firefox"],
  [/\bCriOS\/|\bChrome\/|\bChromium\//, "Chrome"],
  [/\bVersion\/[\d.]+.*\bSafari\//, "Safari"],
];

export const UNKNOWN_DEVICE = "Navegador desconocido";

export function describeUserAgent(ua: string | null | undefined): string {
  if (!ua) return UNKNOWN_DEVICE;
  const s = ua.slice(0, 512);
  const browser = BROWSERS.find(([re]) => re.test(s))?.[1];
  const os = OS.find(([re]) => re.test(s))?.[1];
  if (browser && os) return `${browser} en ${os}`;
  if (browser) return browser;
  if (os) return `Navegador en ${os}`;
  return UNKNOWN_DEVICE;
}

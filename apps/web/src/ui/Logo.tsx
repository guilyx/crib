// The brand: a house drawn the way a floor plan draws it, with its door ajar, next to "crib" set
// in Bricolage Grotesque ExtraBold (outlined, so the logo never waits on a font).
// Masters and usage rules: docs/brand.

/** The house mark. Walls in lamp amber, the door swing in blueprint blue. */
export function Mark({ size = 24, tile = false, className = '' }: { size?: number; tile?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} aria-hidden="true">
      {tile && <rect width="64" height="64" rx="15" fill="var(--ink)" />}
      <path d="M14 50V30L32 14l18 16v20H25" fill="none" stroke="var(--lamp)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M25 50V40" stroke="var(--lamp)" strokeWidth="5" strokeLinecap="round" />
      <path d="M25 40a10 10 0 0 0-10 10" fill="none" stroke="var(--blueprint)" strokeWidth="2.25" strokeLinecap="round" />
    </svg>
  )
}

/** "crib", outlined. Height sets the size; it takes the current text colour. */
export function Wordmark({ height = 18, className = '' }: { height?: number; className?: string }) {
  return (
    <svg viewBox="22 -719 1645 733" height={height} className={className} role="img" aria-label="crib">
      <path fill="currentColor" d="M289 14Q218 14 167.0 -7.5Q116 -29 84.0 -67.0Q52 -105 37.0 -154.0Q22 -203 22 -258Q22 -314 37.0 -364.5Q52 -415 83.5 -455.5Q115 -496 165.5 -519.0Q216 -542 287 -542Q371 -542 422.5 -510.5Q474 -479 494.5 -429.0Q515 -379 506 -321L366 -310Q368 -346 358.5 -369.5Q349 -393 330.0 -404.5Q311 -416 284 -416Q260 -416 241.5 -407.0Q223 -398 210.5 -379.5Q198 -361 191.5 -333.0Q185 -305 185 -266Q185 -216 196.5 -180.0Q208 -144 231.5 -125.0Q255 -106 291 -106Q328 -106 347.0 -124.0Q366 -142 372.0 -169.5Q378 -197 374 -224L523 -217Q529 -173 519.0 -131.5Q509 -90 480.5 -57.0Q452 -24 404.5 -5.0Q357 14 289 14Z M555.0 0V-287V-528H695.0V-318H703.0Q709.0 -402 726.5 -450.5Q744.0 -499 770.5 -519.5Q797.0 -540 830.0 -540Q848.0 -540 867.5 -535.0Q887.0 -530 906.0 -519L898.0 -339Q876.0 -352 855.0 -358.5Q834.0 -365 815.0 -365Q783.0 -365 761.0 -347.0Q739.0 -329 727.5 -294.0Q716.0 -259 716.0 -209V0Z M935.0 0V-528H1097.0V0ZM1015.0 -566Q969.0 -566 944.5 -585.5Q920.0 -605 920.0 -642Q920.0 -680 944.5 -699.5Q969.0 -719 1015.0 -719Q1062.0 -719 1086.5 -699.0Q1111.0 -679 1111.0 -642Q1111.0 -606 1086.5 -586.0Q1062.0 -566 1015.0 -566Z M1466.0 14Q1421.0 14 1387.0 -6.0Q1353.0 -26 1330.5 -65.5Q1308.0 -105 1297.0 -163H1290.0V0H1149.0V-186V-700H1311.0V-545Q1311.0 -518 1308.5 -487.0Q1306.0 -456 1301.5 -423.0Q1297.0 -390 1291.0 -356H1300.0Q1309.0 -422 1332.0 -463.0Q1355.0 -504 1391.0 -523.0Q1427.0 -542 1473.0 -542Q1532.0 -542 1575.5 -512.0Q1619.0 -482 1643.0 -422.0Q1667.0 -362 1667.0 -271Q1667.0 -174 1640.5 -111.0Q1614.0 -48 1568.5 -17.0Q1523.0 14 1466.0 14ZM1409.0 -115Q1439.0 -115 1460.0 -134.5Q1481.0 -154 1492.0 -186.5Q1503.0 -219 1503.0 -258Q1503.0 -297 1493.0 -331.0Q1483.0 -365 1462.0 -386.0Q1441.0 -407 1409.0 -407Q1395.0 -407 1380.5 -402.0Q1366.0 -397 1353.5 -386.5Q1341.0 -376 1331.0 -359.5Q1321.0 -343 1315.0 -319.5Q1309.0 -296 1309.0 -266V-259Q1309.0 -222 1317.5 -195.0Q1326.0 -168 1340.0 -150.0Q1354.0 -132 1372.0 -123.5Q1390.0 -115 1409.0 -115Z" />
    </svg>
  )
}

/** Mark + wordmark, the way the logo is set everywhere. */
export function Logo({ size = 24, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-[0.35em] ${className}`} style={{ fontSize: size }}>
      <Mark size={size} />
      <Wordmark height={size * 0.69} />
    </span>
  )
}

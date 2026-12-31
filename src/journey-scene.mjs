const houses = [
  [60, 235, 1.1], [97, 219, .94], [134, 230, 1.25], [173, 217, .75], [200, 237, .9],
  [366, 243, .62], [397, 253, .85], [426, 221, 1.08], [453, 240, .91],
  [475, 188, .8], [496, 220, 1.0], [524, 209, .96], [554, 226, 1.2],
  [580, 198, .82], [607, 218, 1.25], [634, 183, .73], [657, 199, 1.05],
  [683, 169, .86], [706, 191, 1.1], [720, 218, 1.5]
];

const house = ([x, y, scale], index) => `
  <g transform="translate(${x} ${y}) scale(${scale})">
    <path d="M0 10 18 7v23H0Z" fill="${index % 3 === 0 ? '#b28562' : '#8c7160'}"/>
    <path d="m18 7 7 7v15l-7 1Z" fill="#594f50"/>
    <path d="m-4 11 11-9 15-1 8 13-8-1-9-6-8 6Z" fill="${index % 4 === 0 ? '#804e48' : '#49545a'}"/>
    <path d="m-3 11 8 1 8-6 9 7 8 1M7 2l13-1" fill="none" stroke="#a99a80" stroke-width=".6"/>
    <path d="M4 16h4v7H4zM11 15h4v7h-4zM20 17l3 1v5l-3-1Z" fill="#f4ce87"/>
    <path d="M6 16v7m7-8v7m-9-3h4m3-1h4" stroke="#886550" stroke-width=".55"/>
  </g>`;

const ripples = [
  [120, 277, 85], [91, 285, 38], [260, 271, 41], [307, 284, 76], [417, 274, 18], [484, 287, 85], [601, 277, 46],
  [122, 381, 59], [323, 376, 65], [442, 388, 76], [535, 371, 46], [588, 395, 88], [99, 408, 39],
  [221, 420, 60], [269, 401, 62], [410, 419, 85], [488, 405, 65], [556, 426, 91], [66, 442, 81],
  [180, 462, 82], [312, 441, 75], [438, 450, 90], [527, 469, 124], [641, 444, 58], [211, 479, 108]
];

const trainWindows = [197, 220, 243, 289, 312, 335, 381, 404, 427, 476, 499];
const cedars = [
  [18, 247, 1.2], [29, 243, .8], [41, 249, 1.04], [86, 252, .9], [127, 247, .66],
  [247, 245, .77], [254, 249, 1.1], [267, 251, .9], [281, 253, .67],
  [341, 250, .52], [352, 255, .75], [362, 255, .57], [463, 238, .62],
  [616, 206, .79], [633, 202, .75], [647, 199, .9], [674, 189, .77], [695, 186, 1.2], [709, 177, 1.27]
];

export function journeyScene() {
  return `<svg xmlns="http://www.w3.org/2000/svg" class="journey-scene" viewBox="0 0 720 480" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="journey-sky" x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox">
        <stop stop-color="#8196a2"/><stop offset=".48" stop-color="#e9ba9b"/><stop offset="1" stop-color="#f3cc8f"/>
      </linearGradient>
      <linearGradient id="journey-water" x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox">
        <stop stop-color="#a2a794"/><stop offset=".38" stop-color="#688a88"/><stop offset="1" stop-color="#365e5f"/>
      </linearGradient>
      <linearGradient id="journey-lamp" x1="0" x2="1" y1="0" y2="1" gradientUnits="objectBoundingBox">
        <stop stop-color="#ffdf9e"/><stop offset="1" stop-color="#e8ad66"/>
      </linearGradient>
      <pattern id="journey-sleepers" width="16" height="5" patternUnits="userSpaceOnUse"><path d="m1 0-1 5h5l1-5Z" fill="#424345"/></pattern>
      <filter id="journey-grain" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency=".79" numOctaves="3" stitchTiles="stitch"/>
        <feColorMatrix type="saturate" values="0"/>
      </filter>
    </defs>
    <path d="M0 0h720v292H0Z" fill="url(#journey-sky)"/>
    <circle cx="494" cy="108" r="44" fill="#f8dc99" opacity=".17"/>
    <circle cx="494" cy="108" r="35" fill="#ffe6ad"/>
    <path d="M355 128c32-6 56-4 83-3s55 0 72-4c32-7 57-6 83-1-36-2-66 6-89 8-68 5-126-4-149 0ZM59 89c35-1 51-8 92-6 18 1 41 3 70-1-43 13-79 5-117 8L59 89Zm510-29c37 0 56-6 87-7 25 0 41 1 64-4v3c-44 13-86 4-151 8Z" fill="#f7ddbd" opacity=".44"/>
    <path d="M0 157c49 3 81-17 127-19 25-1 48 15 69 14 36-1 47-24 76-25 37-1 64 25 91 31 36 9 50 6 78 2 42-5 77 16 106 11 38-7 59-30 90-33 24-2 60 1 83-8v141H0Z" fill="#9d9696"/>
    <path d="M0 185c52 5 62-17 112-24 43-7 66 4 101 6 40 2 51-17 81-14 28 3 46 21 72 23 44 4 76-12 115 2 37 13 54 22 83 14 42-11 57-39 90-40 23-1 47 2 66-4v145H0Z" fill="#6e888c"/>
    <path d="M405 221c50-24 77-30 108-35 27-4 38 3 56-5 29-14 33-34 61-41 28-7 48-3 64-18 8-8 15-17 26-19v160H380Z" fill="#667d77"/>
    <path d="M0 187c39-6 63 8 94 9 33 1 60-10 86-6 45 5 56 26 88 39 32 12 69 8 95 23 47-10 66-25 113-28 71-4 97-28 144-24 41 3 80-18 100-42v114H0Z" fill="#4d6b62"/>
    <path d="M0 207c48-8 72 15 119 12 33-2 45-10 65-8 33 1 48 16 75 24-38-8-61-3-82-4-30-2-48 8-66 5-32-5-63-11-111-5Zm421 29c30-10 61-11 83-11 34-1 63-17 86-18 12-1 29-1 45-6 32-10 57-14 85-42v16c-26 22-57 22-77 33-16 9-39 4-55 9-25 9-62 21-83 19-31-2-50 4-84 5Z" fill="#78917b" opacity=".6"/>
    <path d="M130 160q24-3 49 3m58 7q27-8 49-7m24 3q24 10 45 12m110 11q29 11 52 12m126-39q34 2 67-6m-460 82q17 6 37 6m-176-18q33 3 61-8m441-16q28-2 46-9" fill="none" stroke="#c3bb9e" stroke-width=".8" opacity=".48"/>
    <path d="M602 195q54-7 118-50m-90 54q51-8 90-34m-218 47q52 2 96-9m-218 45q58-25 109-23m-431-13q34-10 83-7m-133-5q27-5 57 4" stroke="#9da18b" opacity=".64" stroke-width="1" fill="none"/>
    <path d="M0 265c76-2 114-3 173-7 60-5 96 6 149 6 79 1 109-7 184-6 79 2 139-10 214-16v238H0Z" fill="url(#journey-water)"/>
    <path d="M0 264c91-2 108-1 168-8 60-4 106 8 154 8 76 0 119-10 190-6 71 4 135-9 208-17l0 12c-83 5-126 16-213 12-73-4-114 6-177 6-60 0-103-11-162-7C112 271 49 271 0 275Z" fill="#6e7569"/>
    <path d="M399 277c77 7 133-5 185-5m-138 11c50 2 105-8 143-8m-130 15c58 2 96-6 147-7m-165 13c56 1 109-6 146-7m-258 101c57 0 73-6 110-6m-124 12c44 0 58-4 80-4m-238 36c52-1 73-8 111-6m-97 10c49 1 82-6 117-5" fill="none" stroke="#dac386" stroke-width="1.4" opacity=".64"/>
    <path d="m598 272 17-1m-10 5 8-1m9-7 14-1m-8 6 7-1m37-4 13-2m-7 6 11-1m-252 8 10-1m-7 4 14-1m-4 4 8-1m-363-5h13m-6 4h7m43-6h14m-11 4h8" fill="none" stroke="#f0cf8a" stroke-width="1.6" opacity=".69"/>
    ${ripples.map(([x, y, width], i) => `<path d="M${x} ${y}q${Math.round(width * .44)} ${i % 3 - 2} ${width} -1" fill="none" stroke="${i % 3 === 1 ? '#f4d8a3' : '#c5ccb3'}" opacity="${i % 4 === 0 ? '.58' : '.29'}"/>`).join('')}
    <path d="M378 246c43-13 104-6 151-18s119 0 191-35m-327 51c44-14 71-20 107-19 65 3 127-12 184-36m-658 56c68-8 152 11 193 2" stroke="#bb9f79" stroke-width="1.6" fill="none" opacity=".72"/>
    ${houses.map(house).join('')}
    ${cedars.map(([x, y, scale], i) => `<path transform="translate(${x} ${y}) scale(${scale})" d="m0-24 5 11h-2l5 7H5l5 6H1v3h-2V0h-9l5-6h-3l5-7h-2Z" fill="${i % 3 === 0 ? '#435a51' : '#536a58'}"/>`).join('')}
    <g fill="#e7c685">
      <circle cx="57" cy="254" r="1.6"/><circle cx="117" cy="248" r="1.6"/><circle cx="196" cy="254" r="1.7"/>
      <circle cx="417" cy="263" r="1.5"/><circle cx="476" cy="254" r="1.6"/><circle cx="541" cy="249" r="1.4"/>
      <circle cx="594" cy="245" r="1.5"/><circle cx="630" cy="245" r="1.6"/><circle cx="685" cy="233" r="1.6"/>
    </g>
    <path d="M0 287c26-7 48-11 67-5 26 9 55 9 87 8l-18 17-48 5-88 29Zm720-39c-33 14-50 18-79 19-26 0-34 7-50 18l129 5Z" fill="#64715c"/>
    <path d="M0 347v-9l720-19v10L0 354ZM48 351l1 19 15 2 11-3v-19m126-3v25l14 3 13-3v-26m123-2v28l15 3 14-3v-29m123-2v25l17 3 14-3v-26m124-2v22l14 2 15-4v-21" fill="#586064" stroke="#414b50" stroke-width="2"/>
    <path d="m47 346 20 1 1 24-20-2Zm153-5 20 2v30l-19-2Zm149-4 21 2v34l-20-3Zm150-3 22 1v32l-19-3Zm152-4 21 1v31l-21-3Z" fill="#8f8c79"/>
    <path d="M0 339 720 320v5L0 347Z" fill="#343f44"/>
    <path d="M0 334 720 315v6L0 341Z" fill="#b1a591"/>
    <path d="M0 333 720 314v6L0 339Z" fill="url(#journey-sleepers)"/>
    <path d="m0 334 720-19m-720 16 720-18" stroke="#424b4d" stroke-width="1.6"/>
    <path d="M54 374q17 0 31 4m123 0q29 1 37 5m124-3q19 0 28 6m124-11q21 1 28 4m124-12q19 0 30 5" fill="none" stroke="#345456" stroke-width="1.6" opacity=".76"/>
    <path d="M290 113q6-4 12 1 5-5 10-4m24 17q4-3 8 0 5-4 10-3" fill="none" stroke="#716f71" stroke-width="1.25" stroke-linecap="round"/>
    <g transform="translate(169 273) skewY(-1.5)">
      <path d="M12 51h346v7H12Z" fill="#3b463f"/>
      <path d="M11 55h14l4 7H12Zm61 0h16l-2 7H73Zm37 0h13v7h-15Zm59 0h16v7h-18Zm32 0h16v7h-14Zm64 0h15l-2 7h-14Zm28 0h16v7h-15Zm59 0h11l-3 7h-10Z" fill="#323a3a"/>
      <path d="M0 12Q3 0 18 0h330q19 1 22 14l2 26-4 13H4L0 43Z" fill="#306b67" stroke="#354947" stroke-width="1.3"/>
      <path d="M1 13Q3 0 18 0h330q16 1 21 11L368 32H2Z" fill="#ead7ac"/>
      <path d="M3 10Q8 2 20 2h327q12 0 19 8Z" fill="#d6c6a6"/>
      <path d="M2 33h365v3H2Z" fill="#f2d59a"/>
      <path d="M2 50h366v3H2Z" fill="#244e4f"/>
      <path d="M96 0v53m91-53v53m91-53v53" stroke="#4b534b" stroke-width="2.8"/>
      <path d="M97 3v48m91-48v48m91-48v48" stroke="#dfcfac" stroke-width=".6"/>
      ${trainWindows.map(x => `<g transform="translate(${x - 169} 0)"><rect y="14" width="17" height="15" rx="2" fill="#4c5a54"/><rect x="1.5" y="15.5" width="14" height="11.5" rx="1" fill="url(#journey-lamp)"/><path d="M8.5 15v13M2 26h13" stroke="#8c785a" stroke-width=".8"/></g>`).join('')}
      ${[7, 73, 100, 165, 192, 257, 284, 324].map(x => `<g transform="translate(${x} 0)"><rect y="12.5" width="14" height="39" rx="1" fill="#496d63" stroke="#32534e" stroke-width=".7"/><rect x="2" y="15" width="10" height="16" rx="1" fill="#e1b97b"/><path d="M3 38h2m-2 8h8" stroke="#b9b28a" stroke-width=".65"/></g>`).join('')}
      <path d="M345 7q13 0 21 6l9 5 1 25-3 10h-22l-6-5Z" fill="#40817a" stroke="#305a59" stroke-width="1.2"/>
      <path d="M345 7q16 0 26 9l4 3v18l-7-1-17-3-6-3Z" fill="#dfccaa"/>
      <path d="M349 14q6 0 12 3v14l-12-3Zm14 4 9 2v14l-9-2Z" fill="#364e51"/>
      <path d="M350 16l9 1v5l-9-3Zm15 5 6 1v4l-6-1Z" fill="#9bad99" opacity=".75"/>
      <path d="m348 38 27 4m-22 4 19 3" stroke="#c5bf9b" stroke-width="1.5"/>
      <circle cx="351" cy="40" r="3" fill="#ffe8a0"/><circle cx="373" cy="44" r="2.5" fill="#ffe8a0"/>
      <path d="M43 0v-3h19v3m90 0v-3h17v3m106 0v-4h29v4m23 0v-4h11v4" fill="#72766a" stroke="#78796b" stroke-width="1.1"/>
    </g>
    <path d="M0 433q45-7 75 9c30 16 70 12 88 38H0Zm720-21c-35 6-45 36-77 37-21 1-49 13-55 31h132Z" fill="#405950"/>
    <path d="M0 454q51-15 92 13l55 13H0Zm720-27q-38 11-53 35l-52 18h105Z" fill="#374d46"/>
    <path d="M26 480q3-39-15-68m21 68q-4-33 15-54m8 54q3-28-3-53m13 53q2-21 19-36m548 36q5-23 25-37m7 37q9-28 13-42m4 42q11-42 35-56m-15 56q-3-35 10-75" fill="none" stroke="#b39a6e" stroke-width="1.2" opacity=".8"/>
    <path d="M14 419q-7-11-7-20 9 5 10 21m22 18q8-13 13-16-2 12-13 16m13-4q-4-9 0-19 4 9 2 19m23 18q8-12 15-16-1 9-15 16m574 0q4-12 12-17-1 9-12 17m22-4q0-14 9-22 1 13-9 22m21-4q6-9 13-13 0 7-13 13m17-27q1-9 9-16 2 7-9 16" fill="#ba9f71" opacity=".82"/>
    <rect width="720" height="480" opacity=".24" filter="url(#journey-grain)" style="mix-blend-mode:multiply;pointer-events:none" />
  </svg>`;
}

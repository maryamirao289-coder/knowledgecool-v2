export const logo = `<svg width="36" height="36" viewBox="0 0 40 40" fill="none"><rect width="40" height="40" rx="12" fill="#475de5"/><path d="M7 11l10 3v18L7 28z" fill="#aacfff"/><path d="M19 12l12-5v18l-12 6z" fill="white"/><path d="M22 31l12-6v3l-12 5z" fill="#9cffff"/></svg>`;

// The landscape inherits its sky and ink from the selected palette.
export const mountains = `<svg class="mountains" viewBox="0 0 574 180" preserveAspectRatio="xMaxYMax meet" fill="none" aria-hidden="true">
<defs>
  <linearGradient id="dawn" x1="0" x2="0" y1="0" y2="1"><stop stop-color="var(--sun)"/><stop offset="1" stop-color="var(--sun-edge)"/></linearGradient>
  <linearGradient id="mist"><stop stop-color="white" stop-opacity="0"/><stop offset=".42" stop-color="white"/></linearGradient>
  <linearGradient id="foothills" x1="0" x2=".6" y1="0" y2="1"><stop stop-color="var(--land)"/><stop offset="1" stop-color="var(--ridge)"/></linearGradient>
  <linearGradient id="lake" x1="0" x2=".1" y1="0" y2="1"><stop stop-color="var(--light)"/><stop offset="1" stop-color="var(--shore)"/></linearGradient>
  <mask id="fade-left"><rect width="574" height="180" fill="url(#mist)"/></mask>
  <g id="pine" fill="var(--ink)"><path d="m0 0-4 14h2l-5 10h4l-6 11H9L3 24h4l-5-10h2Z"/><path d="M-1 32h2v8h-2Z"/></g>
  <path id="star" d="m0-5 1.3 3.7L5 0 1.3 1.3 0 5l-1.3-3.7L-5 0l3.7-1.3Z" fill="var(--light)"/>
</defs>
<g mask="url(#fade-left)">
  <circle cx="339" cy="73" r="55" fill="var(--sun)" opacity=".16"/>
  <circle cx="339" cy="73" r="45" fill="url(#dawn)"/>
  <path d="M198 75h107l10-6h-54l-7-4h-24zm151 12h105l-30-8h-32l-13 4h-18z" fill="var(--light)" opacity=".56"/>
  <g stroke="var(--land)" stroke-width="1" stroke-linejoin="round">
    <path d="m397 44 29-18 35 11 34-19 32 11" opacity=".65"/>
    <g fill="var(--light)"><circle cx="397" cy="44" r="2.4"/><circle cx="426" cy="26" r="3"/><circle cx="461" cy="37" r="2.2"/><circle cx="495" cy="18" r="2.5"/><circle cx="527" cy="29" r="2.4"/></g>
  </g>
  <g fill="var(--land)">
    <circle cx="268" cy="22" r="1.7"/><circle cx="260" cy="44" r="1.2"/><circle cx="384" cy="14" r="1.2"/><circle cx="559" cy="51" r="1.8"/><circle cx="408" cy="68" r="1.5"/><circle cx="186" cy="40" r="1.6"/>
  </g>
  <g stroke="var(--land)" stroke-width=".7"><use href="#star" x="232" y="35"/><use href="#star" x="433" y="58"/><use href="#star" x="542" y="45"/></g>
  <path d="M0 117 70 93l36 10 61-25 76 29 85-20 51 11 41-17 52 17 50-30 52-3v115H0Z" fill="var(--haze)"/>
  <path d="m55 131 69-20 32 4 59-30 26 11 37-19 45 34 45-8 18 4 43-18 60 8 85-29v112H55Z" fill="var(--shore)"/>
  <path d="m70 139 42-15 31 2 67-14 30-2 28 8 44-23 80 23 37 2 145-31v91H70Z" fill="var(--land)"/>
  <path d="m177 128 46-10 36 2 75-27 37-28 39 23 18 10 32 20v14H177Z" fill="var(--peak)"/>
  <path d="m371 65-4 17 12 13-25-6-20 4 17-17z" fill="var(--haze)"/>
  <path d="m371 65 5 16 11 7 5-2 23 10-7-10z" fill="var(--shore)"/>
  <path d="M5 135q70-31 124-17l56-14 40 6 105 17 71-27 42-6 131-25v111H5Z" fill="url(#foothills)"/>
  <path d="M175 130c29-7 78-7 119-5 31 2 102-3 174-5l106 4v56H123z" fill="url(#lake)"/>
  <path d="M193 128h126m41-1h53m-145 5h96m-20 5h49m-10 6h23m-130-4h47m-83 16h74m9-3h34m-15 12h38m-65 7h18" stroke="var(--light)" stroke-width="1.8" opacity=".8" stroke-linecap="round"/>
  <path d="M147 120q62 17 105 17l17 4 28 2q-40 5-94 0l-60 11L0 180v-55Z" fill="var(--ridge)"/>
  <path d="M109 140q56-9 110 7l69 33H0v-6Z" fill="var(--ink)"/>
  <path d="m574 79-49 16-56 5-40 13-53 9-23 9h53l96 14 72-5Z" fill="var(--ridge)"/>
  <path d="M407 137q32-14 52-13l18-5 97-8v69H349l60-22 47-9Z" fill="var(--ink)"/>
  <path d="M395 146c18-5 53-5 69-3s24 8 56-2l54-11v50H317l47-13 40-4 16-8 24-5Z" fill="var(--ridge)"/>
  <g transform="translate(472 63)">
    <path d="M-14 36V21L-4 11H8v25Z" fill="var(--light)"/>
    <path d="M-17 21-5 9h14l2 4H-3l-9 8Z" fill="var(--ink)"/>
    <path d="M0 36V13h37v23Z" fill="var(--haze)"/>
    <path d="M0 36V13h22v23Z" fill="var(--light)"/>
    <path d="M-1 13a19.6 19.6 0 0 1 39.2 0Z" fill="var(--peak)"/>
    <path d="M-1 13c0-9 7-19 18-19C9-1 11 7 10 13" fill="var(--light)"/>
    <path d="M19-5Q30-3 31 13h-7Q24 1 19-5" fill="var(--ink)"/>
    <path d="M-3 13h43v3H-3ZM5 36V24h6v12Zm10-16h4v5h-4Zm11 0h4v5h-4Z" fill="var(--ink)"/>
    <path d="m24 5 16-12 4 6-17 9Z" fill="var(--ink)"/>
    <path d="m38-8 4-3 6 9-4 3Z" fill="var(--light)"/>
  </g>
  <path d="M383 128q34-22 66-29l41-3 40 3 44-12v36q-32-9-61-9l-60 3Z" fill="var(--ridge)"/>
  <g><use href="#pine" transform="translate(452 77) scale(.65)"/><use href="#pine" transform="translate(443 84) scale(.48)"/><use href="#pine" transform="translate(518 70) scale(.83)"/><use href="#pine" transform="translate(532 62) scale(1.1)"/><use href="#pine" transform="translate(545 72) scale(.92)"/><use href="#pine" transform="translate(563 63) scale(1.15)"/></g>
  <path d="M386 180q25-15 53-13l43-8 38-19 54-17v57Z" fill="var(--ink)"/>
  <g><use href="#pine" transform="translate(511 107) scale(1.2)"/><use href="#pine" transform="translate(537 89) scale(1.6)"/><use href="#pine" transform="translate(562 72) scale(2.1)"/><use href="#pine" transform="translate(497 129) scale(.72)"/><use href="#pine" transform="translate(480 139) scale(.63)"/><use href="#pine" transform="translate(201 123) scale(.82)"/><use href="#pine" transform="translate(216 116) scale(1.12)"/><use href="#pine" transform="translate(233 134) scale(.74)"/></g>
</g></svg>`;

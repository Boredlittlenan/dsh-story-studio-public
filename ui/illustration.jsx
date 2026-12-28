import React from 'react';

// Vector scenery stays sharp in the narrow sidebar and blends into each palette.
export function Evening(){
  return <svg className="sl-evening" viewBox="0 0 620 130" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <g fill="#ffe8ba">
      {[[68,24],[240,69],[300,13],[366,38],[274,31],[417,15],[455,38],[326,44],[540,23],[602,41],[387,60],[183,48],[482,15],[129,68],[351,18]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i%3===0?1.2:.7}/>)}
      <path d="m221 20 1.1 4.9 4.9 1.1-4.9 1.1L221 32l-1.1-4.9L215 26l4.9-1.1Zm165 3 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"/>
      {[76,60,49,41].map(r=><circle key={r} cx="467" cy="64" r={r} opacity=".055"/>)}
      <circle cx="467" cy="64" r="34" fill="#ffebbf"/>
      <path d="M420 46h33m-44 5h30m36 11h58m-23 3h48" stroke="#fff6dc" strokeWidth="1.4" strokeLinecap="round" opacity=".62"/>
    </g>
    <path d="M90 108Q213 68 258 83Q291 86 328 66T391 65L424 77Q461 86 514 51T590 51L620 42V130H90" fill="var(--mountain)" opacity=".6"/>
    <path d="M150 116Q217 107 283 76T404 84T502 79Q552 54 620 62V130H150" fill="var(--ridge)" opacity=".69"/>
    <path d="M247 92h373v38H247Z" fill="var(--water)"/>
    <path d="M445 96h43m-58 3h39m-10 4h27m-41 4h46m-56 5h19m8 3h21m-51 5h38m-70 1h18m72-23h17m-111 6h30m40 21h22" stroke="#ffdfa4" opacity=".48" strokeLinecap="round" strokeWidth="1.3"/>
    <g fill="var(--near)">
      <path d="M0 73Q32 58 100 69T211 69Q285 44 319 76T412 96L368 103L325 104L344 110Q298 114 321 118L360 130H0Z"/>
      <path d="M490 96Q533 82 548 74L565 69L620 43V130H485L542 117L517 115L559 102Z"/>
      {[277,302,307,312,327,340,349,382,527,537,548,553,565,575,589,608].map((x,i)=>
        <path key={x} transform={'translate('+x+' '+(x>500?85-(x-537)*.26:91-(340-x)*.24)+') scale('+(.26+i%4*.15)+')'} d="M0-49l-7 19h4l-9 14h6l-10 14h14v8h4v-8h13L6-16h5L3-30h4Z"/>)}
      <path d="m354 91 1-9h-6q9-4 14-11 5 7 14 11h-6l1 9Zm-5-17q11-4 14-11 4 7 14 11h-8v4h-12v-4Z"/>
      <path d="M360 83h6v7h-6zm1-9h4v3h-4Z" fill="#ffce86"/>
      <path d="M406 112q13 3 27-1l-5 4h-18Zm10-1q2-9 5 0Z"/>
      <circle cx="418" cy="105" r="1.6"/>
      <path d="m419 109 9 8M382 45q4-1 6 3 2-4 6-5m6-10q4-1 6 3 1-4 6-5m-52 18q3-1 4 2 2-3 5-3" fill="none" stroke="var(--near)" strokeWidth="1.3" strokeLinecap="round"/>
    </g>
  </svg>
}

const motifs=[
  'M3 27Q8 25 9 14M6 24Q1 23 1 18Q5 18 6 24M8 21Q13 17 12 14Q8 16 8 21M7 29Q12 24 16 27Q13 30 7 29',
  'M5 29Q3 24 9 18M5 25Q6 20 3 17Q1 22 5 25M6 24Q7 20 12 20Q12 24 6 24M6 28Q11 23 14 25Q10 29 6 28',
  'M5 27Q10 23 6 14M7 21 2 17 4 22ZM7 24Q10 18 13 19Q13 23 7 24M8 27Q12 24 16 28Q12 30 8 27'
];
export function Seal({name='',large=false}){
  const letters=Array.from(name||'？'),code=letters.reduce((v,x)=>((v*31)^x.codePointAt(0))>>>0,19);
  return <span className={'sl-seal'+(large?' is-large':'')} data-glaze={code%7} aria-hidden="true">
    <svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="14.6" fill="none" stroke="currentColor" strokeWidth=".45"/><path d={motifs[code%3]} fill="currentColor" strokeWidth=".4" stroke="currentColor"/><path d="m24 5 .8 2.2 2.2.8-2.2.8L24 11l-.8-2.2L21 8l2.2-.8Z" fill="currentColor"/></svg>
    <span>{letters.at(-1)}</span>
  </span>
}

// Shared disclosure behavior only; game state and simulation remain in their own modules.
export function closeHudMenus(){for(const el of document.querySelectorAll('details[data-ui-details][open]'))el.open=false;}
document.addEventListener('keydown',e=>{
  if(e.code!=='Escape')return;
  const open=document.querySelector('details[data-ui-details][open]');if(!open)return;
  e.preventDefault();e.stopImmediatePropagation();open.open=false;(document.querySelector('main canvas')??open.querySelector('summary'))?.focus();
},true);
document.addEventListener('pointerdown',e=>{
  const menu=document.getElementById('game-menu');if(menu?.open&&!menu.contains(e.target))menu.open=false;
});

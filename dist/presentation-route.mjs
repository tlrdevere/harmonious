export function presentationRoute(values){
 const route=new URLSearchParams(values),layout=globalThis.document?.body?.dataset?.presentation;
 const space=globalThis.document?.body?.dataset?.community;
 if(space)route.set('space',space);
 if(layout==='canvas'||layout==='outline')route.set('layout',layout);
 return route;
}

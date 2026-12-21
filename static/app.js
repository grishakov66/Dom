const app=document.querySelector('#app'), modal=document.querySelector('#modal');
let me=null,home=null,homes=[],tab='tasks',filter='all';
let invite=new URLSearchParams(location.search).get('join');
let theme='light';
try{if(localStorage.getItem('domio-theme')==='dark')theme='dark'}catch{}
function applyTheme(next){
 theme=next==='dark'?'dark':'light';
 document.documentElement.dataset.theme=theme;
 const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=theme==='dark'?'#0c0d0e':'#f7f8f6';
 try{localStorage.setItem('domio-theme',theme)}catch{}
 document.querySelectorAll('[data-theme-label]').forEach(n=>{n.textContent=theme==='dark'?'Тёмная':'Светлая'});
}
function themeLabel(){const n=el('span','theme-label',theme==='dark'?'Тёмная':'Светлая');n.dataset.themeLabel='';return n}
function themePicker(){
 const choices=el('div','theme-options');for(const [v,label,detail] of [['light','Светлая','Белый фон'],['dark','Тёмная','Чёрный фон']]){
  const b=button('',()=>{applyTheme(v);modal.close()},'theme-option');b.setAttribute('aria-pressed',String(theme===v));add(b,el('div','theme-preview '+v),el('strong','',label),el('span','',detail));choices.append(b)
 }
 dialog('Тема оформления',choices);
}
function themeControl(compact=false){
 const b=button('',themePicker,compact?'ghost small theme-quick':'setting-button theme-control');
 b.setAttribute('aria-label','Изменить тему оформления');if(!compact)b.append(glyph('settings'),el('span','','Тема оформления'));else b.append(el('span','','Тема'));
 b.append(themeLabel());return b;
}
const roleNames={owner:'Владелец',admin:'Администратор',coordinator:'Организатор',reviewer:'Проверяющий',member:'Участник'};
const roleInfo={owner:'Все права и управление ролями.',admin:'Создание и удаление задач, проверка фотоотчётов, приглашение участников.',coordinator:'Создание и назначение задач, просмотр всех задач.',reviewer:'Просмотр всех задач и фотоотчётов, принятие или возврат на доработку.',member:'Просмотр и выполнение доступных задач.'};
function roleName(role){return roleNames[role]||roleNames.member}
function allowed(h,p){return Array.isArray(h.permissions)?h.permissions.includes(p):h.admin&&(p!=='roles'||h.owner===me.id)}
function editRole(m){
 const h=home.home;if(!allowed(h,'roles')||m.id===h.owner)return;
 const field=select('Роль','role',Object.entries(roleNames).filter(([r])=>r!=='owner'));
 const picker=field.querySelector('select');picker.value=m.role||'member';
 const info=el('p','note',roleInfo[picker.value]);picker.onchange=()=>{info.textContent=roleInfo[picker.value]};
 dialog('Роль: '+m.name,form([field,info],'Сохранить роль',async fd=>{
  await api('set-role',{home:h.id,user:m.id,role:fd.get('role')});
  modal.close();await openHome(h.id);notify('Роль обновлена');
 }));
}
function roleGuide(){const content=el('div','list');for(const [r,n] of Object.entries(roleNames))content.append(add(el('div','card'),el('h3','',n),el('p','note',roleInfo[r])));dialog('Роли и права',content)}
async function api(path,body){
 const res=await fetch('/api/'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Domio':'1'},body:JSON.stringify(body)});
 const data=await res.json(); if(!res.ok)throw Error(data.error||'Ошибка сервера');return data;
}
function el(tag,cls,txt){const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;}
function add(parent,...children){parent.append(...children);return parent;}
function button(txt,fn,cls=''){const b=el('button',cls,txt);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){notify(e.message)}finally{b.disabled=false}};return b;}
function notify(msg){const t=document.querySelector('#toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),3500)}
function brand(){return add(el('div','brand'),add(el('span','logo'),glyph('home')),el('span','','domio.'))}
function input(label,name,type='text',required=false){const w=el('div'),l=el('label','',label),i=el('input');i.name=name;i.type=type;i.required=required;return add(w,l,i)}
function select(label,name,opts){const w=el('div'),s=el('select');s.name=name;for(const [v,t] of opts){const o=el('option','',t);o.value=v;s.append(o)}return add(w,el('label','',label),s)}
function form(fields,txt,fn){const f=el('form'),err=el('p','error'),b=el('button','primary',txt);b.type='submit';add(f,...fields,err,b);f.onsubmit=async e=>{e.preventDefault();b.disabled=true;err.textContent='';try{await fn(new FormData(f))}catch(e){err.textContent=e.message}finally{b.disabled=false}};return f}
function dialog(title,content){modal.replaceChildren(add(el('div','dialogtop'),el('h2','',title),button('×',()=>modal.close(),'ghost')),content);if(!modal.open)modal.showModal()}
function maxInitData(){try{return new URLSearchParams(location.hash.slice(1)).get('WebAppData')||window.WebApp?.initData||''}catch{return ''}}
function maxStartParam(raw){try{return new URLSearchParams(raw).get('start_param')||''}catch{return ''}}
async function auth(){
 const login=button('Подключение к MAX…',()=>{},'primary max-login');login.disabled=true;
 const screen=add(el('div','auth max-auth'),add(el('div','auth-top'),brand(),themeControl(true)),add(el('div','max-mark'),'M'),el('h1','','Войдите через MAX'),el('p','',invite?'Авторизуйтесь, чтобы присоединиться к дому.':'Один безопасный вход — без пароля и SMS.'),login,el('p','note','Для использования Domio необходим аккаунт MAX. Без MAX авторизация недоступна.'));
 app.replaceChildren(screen);
 try{
  const info=await api('max-info');let url=info.url;
  if(invite)url=url.replace(/startapp=[^&]*/,'startapp='+encodeURIComponent('join_'+invite));
  login.textContent='Войти через MAX';login.disabled=false;login.onclick=()=>{location.href=url};
 }catch(e){login.textContent='MAX временно недоступен';login.disabled=true;notify(e.message)}
}
async function boot(){try{
 const init=maxInitData();
 if(init){const start=maxStartParam(init);if(start.startsWith('join_'))invite=start.slice(5);await api('max-auth',{initData:init});history.replaceState(null,'',location.pathname+(invite?'?join='+encodeURIComponent(invite):''));}
 me=(await api('me')).user;if(!me)return auth();if(invite){try{const r=await api('join',{invite});invite=null;history.replaceState(null,'',location.pathname);return openHome(r.id)}catch(e){notify(e.message)}}homes=(await api('homes')).homes;if(homes.length===1){tab='tasks';filter='all';return openHome(homes[0].id)}await showHomes()}catch(e){notify(e.message);auth()}}
async function logout(){await api('logout',{});me=null;home=null;auth()}
function layout(){const w=el('div','layout');app.replaceChildren(w);return w}
function header(w){add(w,add(el('header','top'),brand(),button('Мои дома',showHomes,'ghost small')))}
async function showHomes(){home=null;homes=(await api('homes')).homes;const w=layout();add(w,add(el('header','top'),brand(),add(el('div','actions'),themeControl(true),button('Выйти',logout,'ghost small'))),add(el('section','hero'),el('div','eyebrow','Ваше пространство'),el('h1','','Привет, '+me.name+'!'),el('p','','Создайте дом или присоединитесь к близким.')),add(el('div','section'),el('h2','','Мои дома'),button('+ Создать дом',()=>dialog('Создать дом',form([input('Название','name','text',true)],'Создать',async fd=>{const r=await api('create-home',Object.fromEntries(fd));modal.close();await openHome(r.id)})),'primary small')));const grid=el('div','homegrid');for(const h of homes)grid.append(button(h.name+' · '+roleName(h.role||(h.owner===me.id?'owner':'member')),()=>openHome(h.id),'homecard'));if(!homes.length)grid.append(el('div','card empty','Здесь появится ваш дом'));add(w,grid,add(el('div','section'),button('Вступить по приглашению',()=>dialog('Присоединиться',form([input('Ссылка или код','invite','text',true)],'Вступить',async fd=>{let code=String(fd.get('invite')).trim();try{code=new URL(code).searchParams.get('join')||code}catch{}const r=await api('join',{invite:code});modal.close();await openHome(r.id)})))))}
async function openHome(id){home=await api('home/'+id);renderHome()}
function showInvite(){const link=location.origin+'/?join='+encodeURIComponent(home.home.invite);dialog('Пригласить в дом',add(el('div'),el('p','','Отправьте ссылку только знакомым участникам.'),el('div','invitebox',link),button('Скопировать ссылку',async()=>{await navigator.clipboard.writeText(link);notify('Ссылка скопирована')},'primary')))}
function createTask(){const fields=[input('Название','title','text',true),input('Описание','description'),select('Кому назначить','assignee',[['','Любому участнику'],...home.members.map(m=>[m.id,m.name])]),input('Срок','due','date'),select('Фотоотчёт','required',[['','Необязательный'],['1','Обязательный']])];dialog('Новая задача',form(fields,'Добавить',async fd=>{const d=Object.fromEntries(fd);await api('create-task',{...d,home:home.home.id,required:!!d.required});modal.close();await openHome(home.home.id)}))}
function photoData(f){return new Promise((ok,fail)=>{if(!f||!f.size)return ok(null);if(f.size>8*1024*1024)return fail(Error('Фото до 8 МБ'));const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>fail(Error('Не удалось прочитать фото'));r.readAsDataURL(f)})}
function complete(t){const photo=input('Фото'+(t.required?' (обязательно)':''),'photo','file',!!t.required);photo.querySelector('input').accept='image/jpeg,image/png,image/webp';dialog('Фотоотчёт',form([el('p','',t.title),photo,el('p','note','Не загружайте личные документы или фото людей без согласия.'),input('Комментарий','comment')],'Отправить на проверку',async fd=>{await api('complete',{task:t.id,photo:await photoData(fd.get('photo')),comment:fd.get('comment')});modal.close();await openHome(home.home.id)}))}
function glyph(name){
 const paths={home:['M3 10 12 3l9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z','M9 21v-7h6v7'],tasks:['M8 4H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3','M9 2h6v4H9z','m7 13 2 2 4-5','M14 13h3M7 18h10'],members:['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2','M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8','M22 21v-2a4 4 0 0 0-3-3.9','M16 3.1a4 4 0 0 1 0 7.8'],settings:['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8','m10 2-1 3-3 1-3-1-2 4 2 2v2l-2 2 2 4 3-1 3 1 1 3h4l1-3 3-1 3 1 2-4-2-2v-2l2-2-2-4-3 1-3-1-1-3z'],check:['M22 11.1V12a10 10 0 1 1-5.9-9.1','m22 4-10 10-3-3'],camera:['M14 4h-4L8 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-4z','M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8'],chevron:['m9 18 6-6-6-6'],plus:['M12 5v14M5 12h14'],link:['M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2','M14 11a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2'],refresh:['M20 7v5h-5','M20 12a8 8 0 1 0-2 5'],logout:['M10 17l5-5-5-5M15 12H3M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5'],clock:['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20','M12 6v6l4 2']};
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
 for(const d of paths[name]||paths.tasks){const p=document.createElementNS(ns,'path');p.setAttribute('d',d);svg.append(p)}return svg;
}
function iconButton(label,name,action,cls){const b=button('',action,cls);b.append(glyph(name),el('span','',label));return b}
function taskGlyph(t){return t.status==='done'?'check':t.required||t.has_photo?'camera':'home'}
function taskSummary(t){const who=t.assignee_name||'Любой участник';if(t.status==='done')return 'Выполнено'+(t.completed_name?' · '+t.completed_name:'');if(t.status==='review')return 'На проверке'+(t.completed_name?' · '+t.completed_name:'');return [who,t.due?'До '+t.due.split('-').reverse().join('.'):'',t.required?'Нужно фото':''].filter(Boolean).join(' · ')}
function taskDetail(t){
 const h=home.home, content=el('div','detail-content');
 add(content,add(el('div','detail-heading'),add(el('div','taskicon'),glyph(taskGlyph(t))),add(el('div'),el('h3','',t.title),el('p','',taskSummary(t)))),el('span','chip '+t.status,({open:'К выполнению',review:'На проверке',done:'Готово'})[t.status]));
 if(t.description)content.append(el('p','',t.description));
 if(t.completed_name)content.append(el('p','','Выполнил(а): '+t.completed_name+(t.completed_at?' · '+new Date(t.completed_at*1000).toLocaleString('ru-RU'):'')));
 if(t.comment)content.append(el('p','','Комментарий: '+t.comment));
 if(t.has_photo&&(allowed(h,'review')||t.completed_by===me.id)){const img=el('img','photo');img.src='/api/photo/'+t.id;img.alt='Фотоотчёт';content.append(img)}
 const actions=el('div','taskactions');
 if(t.status==='open'&&(!t.assignee||t.assignee===me.id))actions.append(button('Выполнить',()=>complete(t),'primary'));
 if(allowed(h,'review')&&t.status==='review')for(const [a,n] of [[true,'Принять'],[false,'На доработку']])actions.append(button(n,async()=>{await api('review',{task:t.id,approve:a});modal.close();await openHome(h.id)},a?'primary':''));
 if(allowed(h,'delete'))actions.append(button('Удалить',async()=>{if(confirm('Удалить задачу?')){await api('delete-task',{task:t.id});modal.close();await openHome(h.id)}},'danger'));
 content.append(actions);dialog('Задача',content)
}
function renderHome(){
 const {home:h,tasks,members}=home,w=layout();header(w);
 const done=tasks.filter(t=>t.status==='done').length,p=tasks.length?Math.round(done/tasks.length*100):0,bar=el('progress','progress');bar.max=100;bar.value=p;bar.setAttribute('aria-label','Выполнено '+p+'%');
 add(w,add(el('section','hero'),el('div','eyebrow','Ваш дом · '+roleName(h.role||(h.owner===me.id?'owner':'member'))),el('h1','',h.name),el('p','',p+'% задач выполнено'),bar));
 const stats=el('div','stats');for(const [s,n] of [['open','К выполнению'],['review','На проверке'],['done','Готово']]){const b=button('',()=>{tab='tasks';filter=filter===s?'all':s;renderHome()},'stat'+(tab==='tasks'&&filter===s?' selected':''));add(b,el('p','',n),el('strong','',tasks.filter(t=>t.status===s).length));b.setAttribute('aria-pressed',String(tab==='tasks'&&filter===s));stats.append(b)}w.append(stats);
 if(tab==='tasks'){
 const title=add(el('div','section'),el('h2','',allowed(h,'all')?'Все задачи':'Мои задачи'));if(allowed(h,'create'))title.append(iconButton('Задача','plus',createTask,'primary small'));w.append(title);
 if(filter!=='all'){const selected=add(el('div','tabs'),button('Все задачи',()=>{filter='all';renderHome()}),button(({open:'К выполнению',review:'На проверке',done:'Готово'})[filter],()=>{filter='all';renderHome()},'active'));w.append(selected)}
 const list=el('div','list');for(const t of tasks.filter(t=>filter==='all'||filter===t.status)){
 const b=add(el('div','taskbody'),el('h3','',t.title),el('p','task-summary',taskSummary(t)));
 const arrow=button('',()=>taskDetail(t),'task-link');arrow.append(glyph('chevron'));arrow.setAttribute('aria-label','Открыть задачу '+t.title);
 const item=add(el('article','card task'),add(el('div','taskicon'),glyph(taskGlyph(t))),b,arrow);item.onclick=e=>{if(!e.target.closest('button'))taskDetail(t)};list.append(item)}
 if(!list.children.length)list.append(add(el('div','card empty'),add(el('div','taskicon'),glyph('tasks')),el('h3','','Пока нет задач'),el('p','','Новые домашние дела появятся здесь.')));w.append(list);
 }else if(tab==='members'){
 const title=add(el('div','section'),el('h2','','Участники · '+members.length));if(allowed(h,'invite'))title.append(iconButton('Пригласить','plus',showInvite,'primary small'));w.append(title);
 const list=el('div','list');for(const m of members){const row=add(el('div','card member'),el('div','avatar',m.name.charAt(0).toUpperCase()),add(el('div','grow'),el('h3','',m.name+(m.id===me.id?' (вы)':'')),el('p','',roleName(m.id===h.owner?'owner':m.role))));if(allowed(h,'roles')&&m.id!==h.owner){const edit=button('Изменить',()=>editRole(m),'ghost small');edit.setAttribute('aria-label','Изменить роль '+m.name);row.append(edit)}else if(allowed(h,'all'))row.append(el('span','chip','Готово: '+tasks.filter(t=>t.completed_by===m.id&&t.status==='done').length));list.append(row)}w.append(list);
 }else{
 w.append(add(el('div','section'),el('h2','','Настройки дома')));const list=el('div','setting-list');
 if(allowed(h,'invite'))add(list,iconButton('Ссылка-приглашение','link',showInvite,'setting-button'),iconButton('Обновить ссылку','refresh',async()=>{if(confirm('Старая ссылка перестанет работать.')){await api('rotate-invite',{home:h.id});await openHome(h.id)}},'setting-button'));
 if(allowed(h,'roles'))add(list,iconButton('Управление ролями','members',()=>{tab='members';renderHome()},'setting-button'));
 add(list,themeControl(),iconButton('Роли и права','settings',roleGuide,'setting-button'),iconButton('Мои дома','home',showHomes,'setting-button'),iconButton('Выйти из аккаунта','logout',logout,'setting-button danger'));w.append(list)
 }
 const nav=el('nav','bottom');nav.setAttribute('aria-label','Разделы дома');for(const [s,n] of [['tasks','Задачи'],['members','Участники'],['settings','Настройки']]){const b=iconButton(n,s,()=>{tab=s;renderHome()},'nav-item'+(tab===s?' active':''));if(tab===s)b.setAttribute('aria-current','page');nav.append(b)}app.append(nav)
}
setInterval(async()=>{if(home&&!modal.open&&document.visibilityState==='visible'){try{await openHome(home.home.id)}catch{}}},30000);
applyTheme(theme);
boot();


import os, sqlite3, secrets, hashlib, hmac, re, json, time, base64, io, threading
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qsl, urlencode
from urllib.request import Request, urlopen
from http.cookies import SimpleCookie
from PIL import Image, ImageOps
ROOT=Path(__file__).parent
DATA=Path(os.environ.get('DATA_DIR',ROOT/'data')); DATA.mkdir(parents=True,exist_ok=True)
DB=DATA/'domio.sqlite3'
Image.MAX_IMAGE_PIXELS=20_000_000

def connect():
 c=sqlite3.connect(DB,timeout=15); c.row_factory=sqlite3.Row; c.execute('PRAGMA foreign_keys=ON'); return c
with connect() as c:
 c.executescript('''PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,phone TEXT UNIQUE NOT NULL,name TEXT NOT NULL,salt TEXT NOT NULL,password TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER REFERENCES users(id),expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS homes(id INTEGER PRIMARY KEY,name TEXT NOT NULL,owner INTEGER REFERENCES users(id),invite TEXT UNIQUE NOT NULL);
 CREATE TABLE IF NOT EXISTS members(home_id INTEGER REFERENCES homes(id),user_id INTEGER REFERENCES users(id),PRIMARY KEY(home_id,user_id));
 CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY,home_id INTEGER REFERENCES homes(id),title TEXT NOT NULL,description TEXT NOT NULL,assignee INTEGER REFERENCES users(id),due TEXT NOT NULL,required INTEGER NOT NULL,status TEXT DEFAULT 'open',completed_by INTEGER REFERENCES users(id),completed_at INTEGER,photo BLOB,comment TEXT DEFAULT '');''')

 # Preserve existing homes, members and tasks; migrate membership roles in place.
 if 'role' not in {r['name'] for r in c.execute('PRAGMA table_info(members)')}:
  c.execute("ALTER TABLE members ADD COLUMN role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','admin','coordinator','reviewer'))")
 if 'max_id' not in {r['name'] for r in c.execute('PRAGMA table_info(users)')}:
  c.execute("ALTER TABLE users ADD COLUMN max_id TEXT")
  c.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_max_id ON users(max_id) WHERE max_id IS NOT NULL")

ROLES={
 'owner': {'create','review','delete','invite','roles','all'},
 'admin': {'create','review','delete','invite','all'},
 'coordinator': {'create','all'},
 'reviewer': {'review','all'},
 'member': set()
}
def can(h,permission): return permission in ROLES.get(h['role'],set())

def digest(password,salt): return hashlib.scrypt(password.encode(),salt=bytes.fromhex(salt),n=16384,r=8,p=1).hex()
def tokenhash(t): return hashlib.sha256(t.encode()).hexdigest()
def rows(c,sql,args=()): return [dict(x) for x in c.execute(sql,args)]
def max_api(path,method='GET',body=None):
 token=os.environ.get('MAX_BOT_TOKEN',''); require(token,'MAX ещё не подключён',503)
 data=json.dumps(body).encode() if body is not None else None
 req=Request('https://platform-api2.max.ru'+path,data=data,method=method,headers={'Authorization':token,'Content-Type':'application/json'})
 with urlopen(req,timeout=12) as res:return json.loads(res.read())
def validate_max_data(raw):
 token=os.environ.get('MAX_BOT_TOKEN','');require(token,'MAX ещё не подключён',503)
 require(isinstance(raw,str) and 20<len(raw)<20000,'Откройте Domio через MAX',400)
 pairs=parse_qsl(raw,keep_blank_values=True,strict_parsing=True)
 keys=[k for k,_ in pairs];require(len(keys)==len(set(keys)) and keys.count('hash')==1,'Некорректные данные MAX',400)
 supplied=dict(pairs)['hash']; parts=sorted((k,v) for k,v in pairs if k!='hash')
 launch='\n'.join(f'{k}={v}' for k,v in parts)
 secret=hmac.new(b'WebAppData',token.encode(),hashlib.sha256).digest()
 expected=hmac.new(secret,launch.encode(),hashlib.sha256).hexdigest()
 require(hmac.compare_digest(expected,supplied),'Не удалось подтвердить вход через MAX',401)
 values=dict(parts); auth=int(values.get('auth_date','0'));require(abs(int(time.time())-auth)<=3600,'Ссылка MAX устарела. Откройте Domio заново.',401)
 try:user=json.loads(values['user'])
 except Exception:raise ApiError(400,'MAX не передал данные пользователя')
 require(user.get('id'),'MAX не передал идентификатор пользователя',400);return user
def issue_session(c,uid):
 t=secrets.token_urlsafe(32);c.execute('DELETE FROM sessions WHERE expires<?',(int(time.time()),));c.execute('INSERT INTO sessions VALUES(?,?,?)',(tokenhash(t),uid,int(time.time())+2592000));return t
class ApiError(Exception):
 def __init__(self,status,msg): self.status=status; self.msg=msg

def require(cond,msg='Нет доступа',status=403):
 if not cond: raise ApiError(status,msg)
def clean(v,maxlen): return str(v or '').strip()[:maxlen]
def integer(v):
 try:return int(v)
 except:raise ApiError(400,'Некорректный идентификатор')
def photo_bytes(value):
 if not value:return None
 try:
  raw=base64.b64decode(value.split(',',1)[1],validate=True); require(len(raw)<=8*1024*1024,'Фото слишком большое',400)
  with Image.open(io.BytesIO(raw)) as im:
   require(im.format in ('JPEG','PNG','WEBP'),'Выберите JPG, PNG или WebP',400)
   require(im.width*im.height<=20_000_000,'Фото слишком большое',400)
   im=ImageOps.exif_transpose(im).convert('RGB'); im.thumbnail((1600,1600)); out=io.BytesIO(); im.save(out,format='JPEG',quality=85); return out.getvalue()
 except ApiError:raise
 except Exception:raise ApiError(400,'Не удалось открыть фото')
class Handler(BaseHTTPRequestHandler):
 def log_message(self,fmt,*args): pass
 def reply(self,status,data,typ='application/json; charset=utf-8',cookie=None):
  if isinstance(data,dict):data=json.dumps(data,ensure_ascii=False).encode()
  self.send_response(status);self.send_header('Content-Type',typ); self.send_header('Content-Length',str(len(data))); self.send_header('Cache-Control','no-store'); self.send_header('X-Content-Type-Options','nosniff');self.send_header('Referrer-Policy','no-referrer');self.send_header('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'")
  if cookie:self.send_header('Set-Cookie',cookie)
  self.end_headers();self.wfile.write(data)
 def cookie(self,t,age):
  secure=os.environ.get('SECURE_COOKIE','0')=='1';return f'domio={t}; HttpOnly; SameSite=Strict; Path=/; Max-Age={age}'+('; Secure' if secure else '')
 def session(self,c):
  cookies=SimpleCookie();cookies.load(self.headers.get('Cookie','')); t=cookies.get('domio'); raw=t.value if t else ''
  if not raw:return None,''
  row=c.execute('SELECT u.id,u.name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?',(tokenhash(raw),int(time.time()))).fetchone();return (dict(row) if row else None),raw
 def membership(self,c,h,u):
  r=c.execute("SELECT h.*,CASE WHEN h.owner=m.user_id THEN 'owner' ELSE m.role END AS role FROM homes h JOIN members m ON m.home_id=h.id WHERE h.id=? AND m.user_id=?",(h,u)).fetchone(); require(r);return r
 def task(self,c,t,u):
  row=c.execute('SELECT * FROM tasks WHERE id=?',(t,)).fetchone();require(row,'Задача не найдена',404); home=self.membership(c,row['home_id'],u);return row,home
 def do_GET(self):self.run(False)
 def do_POST(self):self.run(True)
 def run(self,post):
  try:
   path=urlparse(self.path).path
   if not post and path in ('/','/style.css','/app.js'):
    name={'/':'index.html','/style.css':'style.css','/app.js':'app.js'}[path]; typ={'/':'text/html; charset=utf-8','/style.css':'text/css; charset=utf-8','/app.js':'text/javascript; charset=utf-8'}[path];return self.reply(200,(ROOT/'static'/name).read_bytes(),typ)
   require(path.startswith('/api/'),'Страница не найдена',404)
   d={}
   if post:
    require(self.headers.get('X-Domio')=='1' and self.headers.get('Content-Type','').split(';')[0]=='application/json','Недопустимый запрос',400)
    n=int(self.headers.get('Content-Length','0'));require(0<n<=12*1024*1024,'Запрос слишком большой',413); d=json.loads(self.rfile.read(n));require(isinstance(d,dict),'Некорректный запрос',400)
   with connect() as c:
    user,raw=self.session(c)
    if not post and path=='/api/max-info':
     info=max_api('/me');username=info.get('username');require(username,'У бота MAX пока нет публичного имени',503)
     return self.reply(200,{'name':info.get('first_name') or 'Domio','url':'https://max.ru/'+username+'?startapp=login'})
    if post and path=='/api/max-auth':
     mu=validate_max_data(d.get('initData'));mid=str(mu['id']);existing=c.execute('SELECT id FROM users WHERE max_id=?',(mid,)).fetchone()
     if existing:uid=existing['id']
     elif user:
      conflict=c.execute('SELECT max_id FROM users WHERE id=?',(user['id'],)).fetchone();require(not conflict['max_id'],'К аккаунту уже привязан другой профиль MAX',409);uid=user['id'];c.execute('UPDATE users SET max_id=? WHERE id=?',(mid,uid))
     else:
      name=clean(' '.join(x for x in (mu.get('first_name'),mu.get('last_name')) if x),40) or clean(mu.get('username'),40) or 'Пользователь MAX'
      salt=secrets.token_hex(16);fallback=secrets.token_urlsafe(32);uid=c.execute('INSERT INTO users(phone,name,salt,password,max_id) VALUES(?,?,?,?,?)',('max:'+mid,name,salt,digest(fallback,salt),mid)).lastrowid
     t=issue_session(c,uid);c.commit();return self.reply(200,{'ok':True,'linked':bool(user and not existing)},cookie=self.cookie(t,2592000))
    if post and path in ('/api/register','/api/login'):
     raise ApiError(410,'Вход по номеру и паролю отключён. Используйте MAX.')
     # Legacy implementation is intentionally unreachable and kept only to avoid
     # changing the existing database during the MAX migration.
     phone=re.sub(r'[\s()-]','',str(d.get('phone','')));password=str(d.get('password',''));require(re.fullmatch(r'\+[1-9]\d{7,14}',phone),'Введите номер в международном формате, например +7…',400);require(8<=len(password)<=128,'Пароль: от 8 до 128 символов',400)
     if path.endswith('register'):
      name=clean(d.get('name'),40);require(name,'Введите имя',400);salt=secrets.token_hex(16)
      try:uid=c.execute('INSERT INTO users(phone,name,salt,password) VALUES(?,?,?,?)',(phone,name,salt,digest(password,salt))).lastrowid
      except sqlite3.IntegrityError:raise ApiError(409,'Номер уже зарегистрирован')
     else:
      r=c.execute('SELECT * FROM users WHERE phone=?',(phone,)).fetchone(); check=digest(password,r['salt'] if r else '0'*32);require(r and hmac.compare_digest(check,r['password']),'Неверный номер или пароль',401);uid=r['id']
     t=issue_session(c,uid);c.commit();return self.reply(200,{'ok':True},cookie=self.cookie(t,2592000))
    if path=='/api/me' and not post:return self.reply(200,{'user':user})
    require(user,'Войдите в аккаунт',401);uid=user['id']
    if post:c.execute('BEGIN IMMEDIATE')
    if post and path=='/api/logout':c.execute('DELETE FROM sessions WHERE token=?',(tokenhash(raw),));c.commit();return self.reply(200,{'ok':True},cookie=self.cookie('',0))
    if not post and path=='/api/homes':return self.reply(200,{'homes':rows(c,"SELECT h.id,h.name,h.owner,CASE WHEN h.owner=m.user_id THEN 'owner' ELSE m.role END AS role FROM homes h JOIN members m ON m.home_id=h.id WHERE m.user_id=? ORDER BY h.id",(uid,))})
    if post and path=='/api/create-home':
     name=clean(d.get('name'),60);require(name,'Введите название дома',400);hid=c.execute('INSERT INTO homes(name,owner,invite) VALUES(?,?,?)',(name,uid,secrets.token_urlsafe(24))).lastrowid;c.execute('INSERT INTO members(home_id,user_id) VALUES(?,?)',(hid,uid));c.commit();return self.reply(200,{'id':hid})
    if post and path=='/api/join':
     r=c.execute('SELECT id FROM homes WHERE invite=?',(clean(d.get('invite'),100),)).fetchone();require(r,'Приглашение недействительно',404);c.execute('INSERT OR IGNORE INTO members(home_id,user_id) VALUES(?,?)',(r['id'],uid));c.commit();return self.reply(200,{'id':r['id']})
    if not post and path.startswith('/api/home/'):
     hid=integer(path.rsplit('/',1)[1]);h=self.membership(c,hid,uid);admin=h['role'] in ('owner','admin'); members=rows(c,"SELECT u.id,u.name,CASE WHEN u.id=? THEN 'owner' ELSE m.role END AS role FROM users u JOIN members m ON m.user_id=u.id WHERE m.home_id=? ORDER BY u.name",(h['owner'],hid));tasks=rows(c,'''SELECT t.id,t.title,t.description,t.assignee,t.due,t.required,t.status,t.completed_by,t.completed_at,t.comment,t.photo IS NOT NULL AS has_photo,u.name AS assignee_name,v.name AS completed_name FROM tasks t LEFT JOIN users u ON u.id=t.assignee LEFT JOIN users v ON v.id=t.completed_by WHERE t.home_id=? AND (? OR t.assignee IS NULL OR t.assignee=? OR t.completed_by=?) ORDER BY t.id DESC''',(hid,can(h,'all'),uid,uid));return self.reply(200,{'home':{'id':hid,'name':h['name'],'admin':admin,'owner':h['owner'],'role':h['role'],'permissions':sorted(ROLES.get(h['role'],set())),'invite':h['invite'] if can(h,'invite') else None},'members':members,'tasks':tasks})
    if post and path=='/api/set-role':
     hid=integer(d.get('home'));h=self.membership(c,hid,uid);require(can(h,'roles'),'Только владелец может менять роли')
     target=integer(d.get('user'));role=d.get('role');require(isinstance(role,str) and role in ('member','admin','coordinator','reviewer'),'Неизвестная роль',400)
     require(target!=h['owner'],'Роль владельца нельзя изменить')
     self.membership(c,hid,target)
     c.execute('UPDATE members SET role=? WHERE home_id=? AND user_id=?',(role,hid,target));c.commit();return self.reply(200,{'ok':True})
    if post and path=='/api/create-task':
     hid=integer(d.get('home'));h=self.membership(c,hid,uid);require(can(h,'create'));title=clean(d.get('title'),100);require(title,'Введите название задачи',400);assignee=integer(d['assignee']) if d.get('assignee') else None
     if assignee:self.membership(c,hid,assignee)
     due=clean(d.get('due'),10);require(not due or re.fullmatch(r'\d{4}-\d{2}-\d{2}',due),'Некорректная дата',400);c.execute('INSERT INTO tasks(home_id,title,description,assignee,due,required) VALUES(?,?,?,?,?,?)',(hid,title,clean(d.get('description'),1000),assignee,due,int(bool(d.get('required')))));c.commit();return self.reply(200,{'ok':True})
    if post and path in ('/api/complete','/api/review','/api/delete-task'):
     tid=integer(d.get('task'));t,h=self.task(c,tid,uid)
     if path.endswith('complete'):
      require(t['status']=='open' and t['assignee'] in (None,uid),'Задача недоступна');photo=photo_bytes(d.get('photo'));require(not t['required'] or photo,'Прикрепите фотографию',400);cur=c.execute("UPDATE tasks SET status='review',completed_by=?,completed_at=?,photo=?,comment=? WHERE id=? AND status='open'",(uid,int(time.time()),photo,clean(d.get('comment'),500),tid));require(cur.rowcount,'Задача уже отправлена',409)
     elif path.endswith('review'):
      require(can(h,'review') and t['status']=='review');approve=d.get('approve') is True;c.execute("UPDATE tasks SET status=? WHERE id=?",('done' if approve else 'open',tid));
      if not approve:c.execute("UPDATE tasks SET completed_by=NULL,completed_at=NULL,photo=NULL,comment='' WHERE id=?",(tid,))
     else:
      require(can(h,'delete'));c.execute('DELETE FROM tasks WHERE id=?',(tid,))
     c.commit();return self.reply(200,{'ok':True})
    if post and path=='/api/rotate-invite':
     hid=integer(d.get('home'));h=self.membership(c,hid,uid);require(can(h,'invite'));c.execute('UPDATE homes SET invite=? WHERE id=?',(secrets.token_urlsafe(24),hid));c.commit();return self.reply(200,{'ok':True})
    if not post and path.startswith('/api/photo/'):
     t,h=self.task(c,integer(path.rsplit('/',1)[1]),uid);require(can(h,'review') or t['completed_by']==uid);require(t['photo'],'Фото отсутствует',404);return self.reply(200,t['photo'],'image/jpeg')
    raise ApiError(404,'Страница не найдена')
  except ApiError as e:self.reply(e.status,{'error':e.msg})
  except (ValueError,TypeError,KeyError):self.reply(400,{'error':'Некорректные данные'})
  except Exception as e: print(type(e).__name__,repr(e),flush=True);self.reply(500,{'error':'Ошибка сервера'})
if __name__=='__main__':
 port=int(os.environ.get('PORT','8000'));print(f'Domio: http://localhost:{port}',flush=True);ThreadingHTTPServer((os.environ.get('HOST','127.0.0.1'),port),Handler).serve_forever()


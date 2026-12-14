import "server-only";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Shared beacon script for contact bridges: same privacy rules as the site tracker. */
function beaconScript(slug: string, path: string) {
  return `
function anSend(kind, extra){
  try{
    var n=navigator; if(n.doNotTrack==="1"||n.globalPrivacyControl===true||document.cookie.indexOf("an_optout=1")>-1) return;
    function r(){var a=new Uint8Array(16);crypto.getRandomValues(a);return Array.from(a,function(b){return b.toString(36).padStart(2,"0")}).join("").slice(0,24)}
    var sid=null; try{sid=sessionStorage.getItem("an_sid"); if(!sid||sessionStorage.getItem("an_c")!==${JSON.stringify(slug)}){sid=r();sessionStorage.setItem("an_sid",sid);sessionStorage.setItem("an_c",${JSON.stringify(slug)})}}catch(e){sid=r()}
    var ev=Object.assign({id:r(),kind:kind,path:${JSON.stringify(path)}},extra);
    var body=JSON.stringify({version:1,sessionId:sid,campaign:${JSON.stringify(slug)},interacted:true,automation:n.webdriver===true,events:[ev]});
    var blob=new Blob([body],{type:"application/json"});
    if(!(n.sendBeacon&&n.sendBeacon("/api/analytics/collect",blob))) fetch("/api/analytics/collect",{method:"POST",body:blob,keepalive:true}).catch(function(){});
  }catch(e){}
}`;
}

const STYLE = `
:root{color-scheme:light;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#e4e5e7;color:#111214}
main{background:#f7f7f7;border:1px solid #111214;padding:32px;max-width:420px;width:calc(100% - 64px)}
h1{font-size:22px;margin:0 0 12px}p{margin:0 0 20px;color:#45484d;line-height:1.5}
.addr{font-size:20px;user-select:all;-webkit-user-select:all;word-break:break-all;margin:0 0 20px;color:#111214}
button,a.btn{display:inline-block;font:inherit;font-weight:500;padding:14px 22px;border:0;background:#3d3dff;color:#fff;cursor:pointer;text-decoration:none}
button:focus-visible,a:focus-visible{outline:2px solid #3d3dff;outline-offset:2px}
.status{min-height:1.5em;margin-top:12px;color:#45484d}`;

function page(title: string, inner: string, script: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>${esc(title)}</title><style>${STYLE}</style></head>
<body><main>${inner}</main><script>${script}</script></body></html>`;
}

export function linkedinBridge(slug: string, profileUrl: string) {
  const href = esc(profileUrl);
  return page(
    "Opening LinkedIn",
    `<h1>Opening LinkedIn…</h1><p>Taking you to Sagnik Dey's LinkedIn profile.</p><a class="btn" id="go" href="${href}" rel="noreferrer">Continue to LinkedIn</a>`,
    `${beaconScript(slug, "/contact/linkedin")}
anSend("outbound",{host:"www.linkedin.com",label:"linkedin"});
setTimeout(function(){location.replace(${JSON.stringify(profileUrl)})},150);`,
  );
}

export function emailBridge(slug: string, email: string) {
  return page(
    "Email Sagnik Dey",
    `<h1>Email Sagnik Dey</h1><p class="addr" id="addr">${esc(email)}</p><button type="button" id="copy">Copy email</button><div class="status" id="status" role="status" aria-live="polite"></div>`,
    `${beaconScript(slug, "/contact/email")}
anSend("page",{activeMs:0,scrollPercent:0});
document.getElementById("copy").addEventListener("click",function(){
  var s=document.getElementById("status");
  navigator.clipboard.writeText(${JSON.stringify(email)}).then(function(){s.textContent="Copied to your clipboard.";anSend("click",{label:"email-copied"})},
  function(){s.textContent="Couldn't copy automatically — select the address above and copy it.";var r=document.createRange();r.selectNodeContents(document.getElementById("addr"));var sel=getSelection();sel.removeAllRanges();sel.addRange(r)});
});`,
  );
}

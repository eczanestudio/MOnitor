/* MOnitor — Cloudflare Turnstile untuk halaman daftar (perlindungan bot pada permintaan kod OTP).
   Cara guna (satu baris dalam daftar.html, sebelum </body>):
     <script src="turnstile.js" data-sitekey="SITE_KEY_ANDA" defer></script>
   Fail ini:
     1. memaparkan kotak "Saya bukan robot" di atas butang "Hantar kod pengesahan ke WhatsApp";
     2. menambah token Turnstile secara automatik pada permintaan POST /otp ke Worker.
   Worker hanya mewajibkan token jika rahsia TURNSTILE_SECRET ditetapkan. */
(function () {
  var me = document.currentScript, key = me && me.getAttribute("data-sitekey");
  if (!key) { console.warn("turnstile.js: data-sitekey tiada"); return; }
  var wid = null, token = "";

  // 1. Muatkan skrip Turnstile & paparkan widget dalam kad OTP
  window.__moTsLoad = function () {
    var send = document.getElementById("otpSend"); if (!send) return;
    var box = document.createElement("div"); box.id = "moTs"; box.style.cssText = "display:flex;justify-content:center;margin:4px 0 12px;min-height:65px";
    send.parentNode.insertBefore(box, send);
    wid = window.turnstile.render(box, {
      sitekey: key, language: "ms", theme: "light",
      callback: function (t) { token = t; },
      "expired-callback": function () { token = ""; },
      "error-callback": function () { token = ""; }
    });
  };
  var s = document.createElement("script");
  s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=__moTsLoad&render=explicit"; s.async = true; s.defer = true;
  document.head.appendChild(s);

  // 2. Sisipkan token pada POST /otp
  var orig = window.fetch;
  window.fetch = function (url, opt) {
    try {
      if (opt && opt.method === "POST" && /\/otp$/.test(String(url)) && typeof opt.body === "string") {
        var b = JSON.parse(opt.body); b.ts = token; opt = Object.assign({}, opt, { body: JSON.stringify(b) });
        // token sekali guna: set semula selepas dihantar
        var p = orig.call(this, url, opt);
        p.finally(function () { token = ""; if (wid !== null && window.turnstile) window.turnstile.reset(wid); });
        return p;
      }
    } catch (e) { console.warn("turnstile.js", e); }
    return orig.apply(this, arguments);
  };
})();

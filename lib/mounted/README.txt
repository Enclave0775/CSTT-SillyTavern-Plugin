CSTT 本地掛載資料夾（Local Mount Folder）
=========================================

把「線上腳本工具」下載下來的腳本檔案放進這個資料夾，並把
manifest.json（{線上URL: 檔名} 對照表）也放在這裡。

SillyTavern 會靜態伺服本外掛資料夾，因此轉換角色卡時，命中
manifest 的線上引用會被改寫為同源靜態路由：

  /scripts/extensions/third-party/CSTT-SillyTavern-Plugin/lib/mounted/<檔名>

優點：腳本不會被打包成 data: URI 塞進卡片 → 卡片體積不膨脹、
開卡不卡死、可離線運作。

範例（九龙巢都 DM）：

  https://testingcf.jsdelivr.net/gh/MagicalAstrogy/MagVarUpdate@beta/artifact/bundle.js
  https://testingcf.jsdelivr.net/gh/MagicalAstrogy/MagVarUpdate@beta/artifact/mvu_zod.js

對應 manifest.json：

  {
    "https://testingcf.jsdelivr.net/gh/MagicalAstrogy/MagVarUpdate@beta/artifact/bundle.js": "bundle.js",
    "https://testingcf.jsdelivr.net/gh/MagicalAstrogy/MagVarUpdate@beta/artifact/mvu_zod.js": "mvu_zod.js"
  }

Chromium 使用者：勾選「線上腳本工具」的「下載後寫入外掛掛載資料夾」，
選取這個資料夾即可一鍵寫入並自動載入對照表。
Firefox 使用者：手動下載後把檔案與 manifest.json 放進此資料夾，
再到外掛設定的「轉換保護與本地掛載」按「重新載入 lib/mounted/manifest.json」。

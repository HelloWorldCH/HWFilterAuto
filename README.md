# HWFilterAuto

จัด tier ของใน Loot Filter ของ **Path of Exile 2** ใหม่ ตามราคาจริงของลีคที่เล่นอยู่ (ราคาจาก [poe.ninja](https://poe.ninja/poe2/economy))
โดย **สีและเสียงยังเป็นของ Filter ต้นแบบทั้งหมด**: โปรแกรมแค่ย้ายชื่อไอเทมไปอยู่ tier ที่ตรงกับราคา

> ปัญหาที่แก้: Filter สำเร็จรูป (NeverSink / FilterBlade) จัด tier ไว้ตายตัว บางลีคของบางอย่างมีราคา บางลีคไม่มี
> เช่นใน 1.0 `Thaumaturgic Flux (Level 20)` อยู่ tier S พื้นขาวเสียงดังเหมือน Divine แต่ราคาจริงแค่ ~1 Chaos

มีให้ใช้ 2 แบบ ผลลัพธ์เหมือนกันทุกไบต์:

- **เว็บ: https://hw-filter-auto.vercel.app** ไม่ต้องลงอะไร เปิดใน browser แล้วใช้ได้เลย (โค้ดอยู่ในโฟลเดอร์ `web/`)
- **โปรแกรม exe** (Windows): ทำงานแบบไม่ต้องเปิด browser และสั่งผ่าน command line / Task Scheduler ได้

![หน้าผลลัพธ์](docs/screenshot.png)

## ใช้ผ่านเว็บ

เปิด **https://hw-filter-auto.vercel.app** แล้ว

1. **เลือก Filter ต้นแบบ**
   - Chrome / Edge: กด **เปิดโฟลเดอร์ Filter ของเกม** แล้วเลือก `Documents\My Games\Path of Exile 2`
     (browser จะถามสิทธิ์อ่าน/เขียน) แล้วเลือก Filter จากรายการ ครั้งต่อไปกด **ใช้โฟลเดอร์เดิม** ได้เลย
   - Browser อื่น หรือไม่อยากให้สิทธิ์โฟลเดอร์: ลากไฟล์ `.filter` มาวาง หรือคลิกเลือกไฟล์
2. **เลือกลีค** และตั้งชื่อไฟล์ที่จะสร้าง (ค่าเริ่มต้น `<ชื่อต้นแบบ>_auto.filter`)
3. กด **ดึงราคาและสร้าง Filter**
   - ถ้าเปิดโฟลเดอร์ไว้ เว็บจะบันทึกไฟล์ลงโฟลเดอร์เกมให้เลย
   - ถ้าไม่ได้เปิด ไฟล์จะถูกดาวน์โหลด ให้ย้ายไปไว้ใน `Documents\My Games\Path of Exile 2`
4. ในเกม: **Options → Game → Item Filter** เลือกไฟล์ `_auto` (ถ้าเลือกไว้อยู่แล้ว กด Reload)

ไฟล์ Filter ประมวลผลใน browser ทั้งหมด ไม่ถูกส่งขึ้น server ส่วนราคาดึงผ่าน `/api/ninja` ของเว็บเอง
(poe.ninja ไม่อนุญาตให้ browser เรียกตรง) ซึ่ง cache ไว้ 10 นาที เกณฑ์ราคา ตัวเลือก และรายการที่ล็อกไว้
เก็บใน browser เครื่องนั้น

หลังสร้างเสร็จ ถ้า Filter ต้นแบบซ่อนของแพงอยู่ จะมีกล่องเตือนสีเหลือง/แดง และแท็บ **ของแพงที่ถูกซ่อน**
(ดูหัวข้อ "กันของแพงโดนซ่อน" ด้านล่าง)

หน้าผลลัพธ์แสดง tier เดิม → tier ใหม่ เป็นสีจริงที่จะเห็นในเกม (สีพื้น สีตัวอักษร สีขอบ จาก Filter ต้นแบบ)
tier ที่ถูกซ่อนจะขีดฆ่าและมีคำว่า "ซ่อน"

## ใช้ผ่านโปรแกรม exe

### 1. ดาวน์โหลด

โหลด `HWFilterAuto-vX.Y.Z-win-x64.exe` จากหน้า [Releases](../../releases) แล้วดับเบิลคลิกได้เลย
(ไฟล์เดียว ไม่ต้องติดตั้ง .NET หรืออะไรเพิ่ม)

### 2. ตั้งค่าครั้งแรก (โปรแกรมจำไว้ให้)

- **โฟลเดอร์ Filter**: โฟลเดอร์ที่เกมอ่าน Filter ปกติคือ `Documents\My Games\Path of Exile 2`
  โปรแกรมเปิดโฟลเดอร์ Documents ของ Windows user ที่รันโปรแกรม ถ้าเล่นเกมด้วย Windows user อื่น
  ให้กด **เลือกโฟลเดอร์…** แล้วเลือกโฟลเดอร์ของ user ที่เล่นเกม
- **ลีค**: รายชื่อมาจาก poe.ninja เช่น Conquerors of Wraeclast
- **Filter ต้นแบบ**: Filter ที่ใช้อยู่ (เช่นที่ทำจาก FilterBlade) โปรแกรมจะไม่แก้ไฟล์นี้
- **ชื่อไฟล์ที่จะสร้าง**: ค่าเริ่มต้นคือ `<ชื่อต้นแบบ>_auto.filter` ในโฟลเดอร์เดียวกัน (ไฟล์เสียง `sounds/xxx.mp3` จึงยังหาเจอ)

### 3. ปรับเกณฑ์ราคา (ถ้าต้องการ)

แท็บ **เกณฑ์ราคา / ตัวเลือก** ตั้งได้ว่าราคาเท่าไหร่ไป tier ไหน แต่ละช่องเลือกหน่วยได้ div / c / ex

| ของทั่วไป | ค่าเริ่มต้น | Unique | ค่าเริ่มต้น |
|---|---|---|---|
| S | ≥ 1 div | T1 | ≥ 1 div |
| A | ≥ 5 c | T2 | ≥ 5 c |
| B | ≥ 1 c | T3 | ≥ 1 c |
| C | ≥ 5 ex | T4 | ที่เหลือ |
| D | ≥ 2 ex | | |
| E | ที่เหลือ | | |

### 4. กด "ดึงราคาและสร้าง Filter"

ใช้เวลาไม่กี่วินาที แล้วโปรแกรมจะเปิดแท็บ **ผลลัพธ์** ให้ดู

- แต่ละแถวบอกราคา, tier เดิม → tier ใหม่, ในเกมแสดงหรือซ่อน และสถานะ (↑ ขึ้น / ↓ ลง)
- ค้นหาชื่อ หรือกรองตามหมวด / สถานะได้
- ไม่อยากให้ไอเทมไหนถูกย้าย: คลิกขวา → **ล็อก / ปลดล็อก** แล้วกดสร้างใหม่
- แท็บ **ของใหม่ที่ Filter ไม่รู้จัก**: ของที่มีราคาแต่ไม่มีชื่อใน Filter ต้นแบบ (ดูหัวข้อด้านล่าง)

### 5. ใช้ในเกม

**Options → Game → Item Filter** แล้วเลือกไฟล์ `_auto` (ถ้าเลือกไว้อยู่แล้ว กด Reload)

### 6. สร้างใหม่เมื่อราคาเปลี่ยน

กดสร้างใหม่ได้เรื่อย ๆ: ไฟล์ `_auto` จะถูกเขียนทับ ส่วนไฟล์ต้นแบบไม่ถูกแตะ
ถ้าอัปเดต Filter ต้นแบบจาก FilterBlade ก็แค่เลือกไฟล์ใหม่เป็นต้นแบบ
อยากให้สร้างใหม่อัตโนมัติทุกวัน ใช้ Task Scheduler กับโหมด command line (หัวข้อด้านล่าง)

## โปรแกรมทำงานยังไง

### ทำไมย้าย tier ได้โดยสีกับเสียงไม่เปลี่ยน

Filter ของ NeverSink (ที่ทำจาก FilterBlade) แบ่งเป็น block และแต่ละ block มีป้ายบอกหมวดกับ tier
เช่น block นี้คือ Currency tier B:

```
Show # %H7 $type->currency $tier->b !currency_b
	Class == "Stackable Currency"
	BaseType == "Chaos Orb" "Gemcutter's Prism" ...   ← รายชื่อไอเทมใน tier นี้
	SetBackgroundColor 245 105 90 255                 ← สี/เสียงของ tier นี้
	PlayAlertSound 2 300
```

ถ้าย้ายชื่อไอเทมจากบรรทัด `BaseType` ของ block หนึ่งไปใส่อีก block ไอเทมนั้นจะได้สีและเสียงของ block ใหม่ทันที
โปรแกรมจึงแก้แค่บรรทัด `BaseType` ส่วนสี เสียง beam ไอคอน minimap และ Show/Hide ใช้ของ Filter ต้นแบบทั้งหมด

### ขั้นตอนตอนกดปุ่ม

1. **อ่าน Filter ต้นแบบ** แล้วหา block ที่มีป้าย tier ของหมวดที่โปรแกรมจัด: Currency, Essence, Omen,
   Rune / Soul Core / Idol, Catalyst, Liquid Emotion, Fragment / Tablet, Lineage Gem, Forgemark และ Unique
2. **ดึงราคาจาก poe.ninja** ของลีคที่เลือก (Currency, Fragments, Abyssal Bones, Essences, Soul Cores, Idols,
   Runes, Omens, Expedition, Liquid Emotions, Catalysts, Verisium, Forgemarks, Lineage Gems, Precursor Tablets
   และ Unique ทุกหมวด) พร้อมอัตราแลก div / c / ex ของลีคนั้น
3. **หา tier ใหม่ของแต่ละไอเทม** ตามเกณฑ์ราคา แล้วย้ายชื่อไปไว้ใน block ของ tier นั้น
   เช่น `Thaumaturgic Flux (Level 20)` ราคาจริง ~1 c จึงถูกย้ายออกจาก S (พื้นขาวแบบ Divine) ไปอยู่ B
4. **จัดการ block ที่ว่าง/เต็ม**: tier ที่ไม่เหลือของจะถูก comment ปิด (ถ้าเปิดไว้โดยไม่มีรายชื่อ block
   จะจับไอเทมทุกชิ้นใน Class นั้น) ส่วน tier ที่เคยว่างแล้วมีของย้ายเข้ามาจะถูกเปิดใช้
5. **บันทึกไฟล์ใหม่** เป็น `_auto.filter` พร้อมหมายเหตุด้านบนไฟล์ว่าใช้ลีคไหน ราคาเมื่อไหร่ ย้ายไปกี่ไอเทม

### ของที่ไม่ถูกย้าย

- ของที่มี block และเสียงเฉพาะของตัวเอง (เช่น Divine ที่ใช้ `dv.mp3`, Mirror, Hinekora's Lock, เข็มขัดที่ใช้ `jaja.mp3`)
- ของที่ poe.ninja ไม่มีราคา: คง tier เดิมของต้นแบบ (ติ๊กตัวเลือกเพื่อส่งไป tier ต่ำสุดแทนได้)
- ของที่คลิกขวา **ล็อก** ไว้ในหน้าผลลัพธ์
- Unique / Tablet ที่มีคนขายน้อยกว่าที่ตั้งไว้ (ค่าเริ่มต้น 5 ชิ้น) ไม่นับราคา เพราะมักเป็นราคาปั่น
- Currency / Rune / Omen / Essence ฯลฯ ที่**ซื้อขายกันน้อยกว่าที่ตั้งไว้** (ค่าเริ่มต้น 3 ชิ้น คิดจาก volume ÷ ราคา
  ของ poe.ninja) คง tier เดิม เพราะราคาจากการซื้อขายแค่ครั้งสองครั้งมักเพี้ยน เช่น Perfect Charging Rune ที่
  ราคา 1.7 div จากการซื้อขาย ~2 ชิ้น จะไม่ถูกดันขึ้น tier S (สีเดียวกับ Divine) ดูได้ในหน้าผลลัพธ์ ตัวกรอง
  "ซื้อขายน้อย"
- ส่วนอื่นของ Filter (rare, crafting base, waystone, leveling ฯลฯ) ไม่ถูกแตะเลย

### กันของแพงโดนซ่อน

Filter แบบ strict มักซ่อนบาง tier ทั้งก้อน และบาง block ที่โปรแกรมไม่ได้จัด tier ให้ (เช่น `uniques t3boss`
ของ NeverSink) ก็ถูกตั้งเป็น Hide ด้วย ของแพงที่อยู่ในนั้นจึงหายไปเงียบๆ เช่นใน 1.0 base `Silk Robe` ของ
**Temporalis (~2000 div)** ถูกซ่อนโดย block `t3boss` ของ Filter VERY STRICT

หลังจัด tier เสร็จ โปรแกรมจะ **จำลองว่าเกมทำอะไรกับไอเทมแต่ละชิ้น** (ของดรอปปกติในแมพ area level 80, stack 1,
ไม่ corrupt) โดยไล่ block จากบนลงล่างแบบเดียวกับเกม (block แรกที่ตรงชนะ, `Continue` ให้ block หลังทับได้)
แล้วรายงานของที่ราคา ≥ เกณฑ์ (ค่าเริ่มต้น 5 c) ที่จะถูกซ่อน พร้อมบอกว่า block ไหน บรรทัดไหนซ่อน

- **แสดงของพวกนี้เสมอ** (เปิดไว้เป็นค่าเริ่มต้น): เพิ่ม block `Show` ไว้บนสุดของไฟล์ ใช้เงื่อนไขและสี/เสียงของ
  tier ที่ราคาควรได้ (ถ้า tier นั้นถูกตั้ง Hide จะใช้ tier ที่สูงกว่าซึ่ง Show อยู่) block นี้อยู่ระหว่าง
  `# [HWFilterAuto safety]` กับ `# [/HWFilterAuto safety]` และถูกลบ/สร้างใหม่ทุกครั้งที่สร้าง
- ปิดตัวเลือกนี้ถ้าตั้งใจซ่อนเอง โปรแกรมจะแค่แจ้งเตือน (command line: `--no-safety`)
- ของที่**ไม่มีชื่อใน Filter ต้นแบบ** ก็ถูกตรวจด้วย (Class เดาจากของหมวดเดียวกันบน poe.ninja ที่ต้นแบบรู้จัก)
  ถ้าถูก block ทั่วไปซ่อน จะ**เตือนอย่างเดียว** ไม่เพิ่ม block แสดงให้ เพราะชื่อที่เกมไม่รู้จักทำให้ทั้ง Filter
  โหลดไม่ขึ้น ให้อัปเดต Filter ต้นแบบจาก FilterBlade แทน
- เงื่อนไขที่โปรแกรมตัดสินไม่ได้ (เช่น `Width`, `DropLevel`, `HasExplicitMod`) ถือว่าไม่ตรง จึงอาจพลาด block
  ซ่อนที่ใช้เงื่อนไขพวกนี้ได้ ส่วน Class ของไอเทมเดาจาก block ในหมวดของมันเองใน Filter

### Show/Hide เป็นของต้นแบบ

แต่ละ tier ยัง Show หรือ Hide ตามที่ Filter ต้นแบบตั้งไว้ เช่นต้นแบบระดับ Very Strict มักตั้ง Currency tier D กับ E
เป็น Hide ของที่ราคาตกลงไปอยู่ D/E จึงถูกซ่อน ถ้าอยากเห็นให้ลดเกณฑ์ราคา หรือแก้ tier นั้นใน FilterBlade เป็น Show

### Unique

Filter แยก Unique ได้แค่ตาม base type (เช่น `Heavy Belt`) โปรแกรมจึงใช้ราคา Unique ที่**แพงที่สุด**ของ base นั้น
คอลัมน์ "ราคามาจาก" บอกว่า Unique ตัวไหนทำให้ base นั้นแพง

### ของใหม่ที่ Filter ไม่รู้จัก

ถ้า poe.ninja มีของที่ไม่มีชื่ออยู่ใน Filter ต้นแบบเลย โปรแกรมจะ**ไม่เติมชื่อใหม่**ลงไป (ชื่อที่เกมไม่รู้จักอาจทำให้ Filter error)
ของพวกนี้แสดงในแท็บ **ของใหม่ที่ Filter ไม่รู้จัก** พร้อมช่อง "ในเกม" ที่บอกว่าต้นแบบจะแสดงหรือซ่อน (ตรวจเฉพาะ
ของที่ราคาถึงเกณฑ์แจ้งเตือน) Filter ของ NeverSink ปกติจะแสดงของพวกนี้ตามกฎ unknown item (สีชมพู) แต่ถ้าต้นแบบ
มี block ซ่อนแบบกว้างๆ ของแพงที่ถูกซ่อนจะขึ้นเตือนในแท็บ **ของแพงที่ถูกซ่อน** ด้วย ถ้าอยากให้ครบ ให้อัปเดต
Filter ต้นแบบจาก FilterBlade แล้วสร้างใหม่

## ใช้ผ่าน command line

ถ้าใส่ argument โปรแกรมจะทำงานโดยไม่เปิดหน้าต่าง เหมาะกับ Task Scheduler ให้สร้างใหม่ทุกวัน
(ตั้งเกณฑ์ราคาในหน้าต่างก่อนหนึ่งครั้ง โหมดนี้จะใช้ค่าที่บันทึกไว้):

```powershell
HWFilterAuto.exe --template "MyFilter.filter"
HWFilterAuto.exe --template "MyFilter.filter" --league "Conquerors of Wraeclast"
HWFilterAuto.exe --template "MyFilter.filter" --output "MyFilter_auto.filter" --report prices.csv
HWFilterAuto.exe --list-leagues
```

- `--template` ชื่อไฟล์ในโฟลเดอร์ Filter หรือ path เต็ม
- `--league` ไม่ใส่ = ลีคที่บันทึกไว้ในหน้าต่าง หรือลีค softcore ปัจจุบัน
- `--report` เขียนราคาและ tier ของทุกไอเทมเป็น CSV
- `--no-safety` แค่เตือนของแพงที่ถูกซ่อน ไม่เพิ่ม block แสดง
- `--min-traded <n>` Currency / Rune / Omen ต้องซื้อขายอย่างน้อย n ชิ้น ไม่งั้นคง tier เดิม (ค่าเริ่มต้น 3)
- ของแพงที่ถูกซ่อนจะพิมพ์ออกมาในบรรทัด `Hidden` ทุกครั้ง
- เกณฑ์ราคาใช้ค่าที่บันทึกไว้จากหน้าต่าง

## การตั้งค่า

บันทึกไว้ที่ `%APPDATA%\HWFilterAuto\settings.json` ถ้าวางไฟล์ `HWFilterAuto.settings.json` ไว้ข้าง exe
โปรแกรมจะใช้ไฟล์นั้นแทน (portable)

## Log สำหรับแจ้งปัญหา

- **exe**: เขียน log ทุกครั้งที่เปิดโปรแกรมไว้ที่ `%APPDATA%\HWFilterAuto\logs\` (หรือ `logs\` ข้างไฟล์ตั้งค่าแบบ
  portable) เก็บไว้ 14 วัน แท็บ **Log** มีปุ่ม **ส่งออก Log (zip)** ที่รวม log, ไฟล์ตั้งค่า และข้อมูลเครื่อง
  (Windows / .NET / path) ไว้ไฟล์เดียว ถ้าโปรแกรมแครช จะบันทึกรายละเอียดลง log ก่อนแจ้งเตือน
- **เว็บ**: เก็บ log ไว้ใน browser (1000 บรรทัดล่าสุด ไม่ถูกส่งไปไหน) แท็บ **Log** มีปุ่ม **ดาวน์โหลด Log**
  ที่รวม log, การตั้งค่า และชื่อ browser
- ส่งไฟล์มาที่ [GitHub Issues](https://github.com/HelloWorldCH/HWFilterAuto/issues) ได้เลย

## Build เอง

### เว็บ

ต้องมี [Node.js 22+](https://nodejs.org)

```powershell
cd web
npm install
npm run dev      # http://localhost:5173 (dev server ส่ง /api/ninja ไป poe.ninja ให้)
npm test
npm run build
```

Deploy บน [Vercel](https://vercel.com): project เชื่อมกับ repo นี้แล้ว (Root Directory = `web`) push ขึ้น `main`
เมื่อไหร่ Vercel build และขึ้นเว็บให้เอง ถ้าจะ deploy มือ ให้รัน `vercel deploy --prod` ที่โฟลเดอร์หลักของ repo
(`.vercelignore` ส่งขึ้นไปแค่ `web/`) ส่วน `web/vercel.json` กำหนดให้ build แบบ Vite (ออกที่ `dist`) และชี้
`/api/ninja/*` ไปที่ `web/api/ninja.js` ซึ่งเป็น Vercel Function ที่ส่งต่อเฉพาะ endpoint ของ poe.ninja ที่ใช้

ส่วนจัด tier ใน `web/src/core/` แปลงมาจาก `src/HWFilterAuto.Core/` ทีละไฟล์ ถ้าแก้กฎการจัด tier ต้องแก้ทั้งสองที่
และ test ทั้งสองฝั่งใช้ case เดียวกัน

### โปรแกรม exe

ต้องมี [.NET 10 SDK](https://dotnet.microsoft.com/download)

```powershell
dotnet test HWFilterAuto.sln
dotnet publish src/HWFilterAuto/HWFilterAuto.csproj -c Release -o publish
```

ได้ `publish/HWFilterAuto.exe` ไฟล์เดียว (self-contained) ส่วน tag `vX.Y.Z` ที่ push ขึ้น GitHub จะ build และสร้าง Release ให้เอง

- `web/`: เว็บ (Vite + React + TypeScript + Tailwind) และ Vercel Function `api/ninja.js`
- `src/HWFilterAuto.Core`: อ่าน/เขียน Filter, ดึงราคา poe.ninja, จัด tier
- `src/HWFilterAuto`: หน้าต่าง WPF และโหมด command line
- `tests/HWFilterAuto.Tests`: unit test

---

ราคาจาก [poe.ninja](https://poe.ninja) · โครงสร้าง tier ตาม [NeverSink's filter](https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2) / [FilterBlade](https://www.filterblade.xyz)
ไม่เกี่ยวข้องกับ Grinding Gear Games

License: [MIT](LICENSE)

# HWFilterAuto

จัด tier ของใน Loot Filter ของ **Path of Exile 2** ใหม่ ตามราคาจริงของลีคที่เล่นอยู่ (ราคาจาก [poe.ninja](https://poe.ninja/poe2/economy))
โดย **สีและเสียงยังเป็นของ Filter ต้นแบบทั้งหมด**: โปรแกรมแค่ย้ายชื่อไอเทมไปอยู่ tier ที่ตรงกับราคา

> ปัญหาที่แก้: Filter สำเร็จรูป (NeverSink / FilterBlade) จัด tier ไว้ตายตัว บางลีคของบางอย่างมีราคา บางลีคไม่มี
> เช่นใน 1.0 `Thaumaturgic Flux (Level 20)` อยู่ tier S พื้นขาวเสียงดังเหมือน Divine แต่ราคาจริงแค่ ~1 Chaos

![หน้าผลลัพธ์](docs/screenshot.png)

## วิธีใช้

1. ดาวน์โหลด `HWFilterAuto-vX.Y.Z-win-x64.exe` จากหน้า [Releases](../../releases) (ไฟล์เดียว ไม่ต้องติดตั้ง .NET)
2. เปิดโปรแกรม แล้วเลือก
   - **ลีค**: รายชื่อมาจาก poe.ninja
   - **Filter ต้นแบบ**: Filter ที่ใช้อยู่ (เช่นที่ทำจาก FilterBlade) โปรแกรมจะไม่แก้ไฟล์นี้
   - **ชื่อไฟล์ที่จะสร้าง**: ค่าเริ่มต้นคือ `<ชื่อต้นแบบ>_auto.filter` ในโฟลเดอร์เดียวกัน (ไฟล์เสียงแบบ `sounds/xxx.mp3` จึงยังใช้ได้)
3. กด **ดึงราคาและสร้าง Filter**
4. ในเกม: **Options → Game → Item Filter** เลือกไฟล์ `_auto.filter` (ถ้าเลือกไว้แล้ว กด Reload)

ราคาเปลี่ยนทุกวัน กดสร้างใหม่ได้เรื่อย ๆ: ไฟล์ `_auto` จะถูกเขียนทับ ส่วนไฟล์ต้นแบบไม่ถูกแตะ

## โปรแกรมทำอะไรกับ Filter

Filter ของ NeverSink ติดป้ายแต่ละ block ไว้ เช่น `Show # $type->currency $tier->a` โปรแกรมอ่านป้ายนี้แล้ว:

- ดึงราคาจาก poe.ninja: Currency, Fragments, Abyssal Bones, Essences, Soul Cores, Idols, Runes, Omens, Expedition,
  Liquid Emotions, Catalysts, Verisium, Forgemarks, Lineage Gems, Precursor Tablets และ Unique ทุกหมวด
- ไอเทมที่มีราคา ถูกย้ายไป tier ตามเกณฑ์ (แก้ได้ในแท็บ **เกณฑ์ราคา / ตัวเลือก**, หน่วย div / c / ex):

  | ของทั่วไป | ค่าเริ่มต้น | Unique | ค่าเริ่มต้น |
  |---|---|---|---|
  | S | ≥ 1 div | T1 | ≥ 1 div |
  | A | ≥ 5 c | T2 | ≥ 5 c |
  | B | ≥ 1 c | T3 | ≥ 1 c |
  | C | ≥ 5 ex | T4 | ที่เหลือ |
  | D | ≥ 2 ex | | |
  | E | ที่เหลือ | | |

  หมวดที่จัด: Currency, Liquid Emotions, Catalysts, Essences, Omens, Runes / Soul Cores / Idols, Lineage Gems,
  Fragments / Tablets, Forgemarks และ Uniques
- **สี เสียง beam minimap icon และ Show/Hide ของแต่ละ tier ไม่เปลี่ยน**: ถ้าต้นแบบตั้ง tier D เป็น Hide ของที่ย้ายไป D ก็จะถูกซ่อน
- tier ที่เคยว่าง (NeverSink comment ไว้) จะถูกเปิดเมื่อมีของย้ายเข้า tier ที่ไม่เหลือของจะถูก comment ปิด
- ส่วนอื่นของ Filter (rare, crafting base, waystone, leveling ฯลฯ) ไม่ถูกแตะเลย

### ของที่ไม่ถูกย้าย

- ของที่มี block และเสียงเฉพาะของตัวเอง (เช่น Divine ที่ใช้ `dv.mp3`, Mirror, Hinekora's Lock, เข็มขัดที่ใช้ `jaja.mp3`)
- ของที่ poe.ninja ไม่มีราคา: คง tier เดิมของต้นแบบ (ติ๊กตัวเลือกเพื่อส่งไป tier ต่ำสุดแทนได้)
- ของที่คลิกขวา **ล็อก** ไว้ในหน้าผลลัพธ์
- Unique / Tablet ที่มีคนขายน้อยกว่าที่ตั้งไว้ (ค่าเริ่มต้น 5 ชิ้น) ไม่นับราคา เพราะมักเป็นราคาปั่น

### Unique

Filter แยก Unique ได้แค่ตาม base type (เช่น `Heavy Belt`) โปรแกรมจึงใช้ราคา Unique ที่**แพงที่สุด**ของ base นั้น
คอลัมน์ "ราคามาจาก" บอกว่า Unique ตัวไหนทำให้ base นั้นแพง

### ของใหม่ที่ Filter ไม่รู้จัก

ถ้า poe.ninja มีของที่ไม่มีชื่ออยู่ใน Filter ต้นแบบเลย โปรแกรมจะ**ไม่เติมชื่อใหม่**ลงไป (กันเกมแจ้ง error ถ้าชื่อไม่ตรง)
ของพวกนี้แสดงในแท็บ **ของใหม่ที่ Filter ไม่รู้จัก** และในเกมจะโผล่ตามกฎ unknown item (สีชมพู) ของ NeverSink
ถ้าอยากให้ครบ ให้อัปเดต Filter ต้นแบบจาก FilterBlade แล้วสร้างใหม่

## ใช้ผ่าน command line

ถ้าใส่ argument โปรแกรมจะทำงานโดยไม่เปิดหน้าต่าง (เหมาะกับ Task Scheduler ให้สร้างใหม่ทุกวัน):

```powershell
HWFilterAuto.exe --template "playkite1.0.filter" --league "Conquerors of Wraeclast"
HWFilterAuto.exe --template "playkite1.0.filter" --output "playkite1.0_auto.filter" --report prices.csv
HWFilterAuto.exe --list-leagues
```

- `--template` ชื่อไฟล์ในโฟลเดอร์ Filter หรือ path เต็ม
- `--league` ไม่ใส่ = ลีคที่บันทึกไว้ในหน้าต่าง หรือลีค softcore ปัจจุบัน
- `--report` เขียนราคาและ tier ของทุกไอเทมเป็น CSV
- เกณฑ์ราคาใช้ค่าที่บันทึกไว้จากหน้าต่าง

## การตั้งค่า

บันทึกไว้ที่ `%APPDATA%\HWFilterAuto\settings.json` ถ้าวางไฟล์ `HWFilterAuto.settings.json` ไว้ข้าง exe
โปรแกรมจะใช้ไฟล์นั้นแทน (portable)

## Build เอง

ต้องมี [.NET 10 SDK](https://dotnet.microsoft.com/download)

```powershell
dotnet test HWFilterAuto.sln
dotnet publish src/HWFilterAuto/HWFilterAuto.csproj -c Release -o publish
```

ได้ `publish/HWFilterAuto.exe` ไฟล์เดียว (self-contained) ส่วน tag `vX.Y.Z` ที่ push ขึ้น GitHub จะ build และสร้าง Release ให้เอง

- `src/HWFilterAuto.Core`: อ่าน/เขียน Filter, ดึงราคา poe.ninja, จัด tier
- `src/HWFilterAuto`: หน้าต่าง WPF และโหมด command line
- `tests/HWFilterAuto.Tests`: unit test

---

ราคาจาก [poe.ninja](https://poe.ninja) · โครงสร้าง tier ตาม [NeverSink's filter](https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2) / [FilterBlade](https://www.filterblade.xyz)
ไม่เกี่ยวข้องกับ Grinding Gear Games

License: [MIT](LICENSE)

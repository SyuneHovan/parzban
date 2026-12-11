# Պարզբան

Դասախօսներ, որոնք ցանկացած թեմա բացատրում են հանգիստ, պարզ ու պատկերաւոր. խօսում են ձայնով ու միաժամանակ նկարում գրատախտակին։

- Ստեղծում ես դասախօս՝ անունով, թեմայով ու հրահանգներով։ Հրահանգները կարող ես փոխել ցանկացած պահի, նաեւ դասի ընթացքում (☰ կոճակը)։
- Դասը կարող ես կանգնեցնել, ետ գնալ նախորդ էջերին, ընդհատել ու հարց տալ գրելով կամ խօսելով։
- Դասերը պահուում են, ու կարող ես յետոյ շարունակել։

## Ինչպէս է աշխատում

| Մաս | Որտեղ է |
| --- | --- |
| Էջեր (առանց build-ի, մաքուր HTML/CSS/JS) | `index.html`, `css/app.css`, `js/` |
| Գրատախտակ՝ ձեռքով գծուող ձեւեր, տեքստ, բանաձեւեր (KaTeX), գրաֆիկներ | `js/board.js`, `js/expr.js` |
| Դասի ընթացք՝ ձայն + նկար, դադար, հարցեր | `js/player.js` |
| API (Vercel functions) | `api/` |
| Claude-ի հրահանգներ ու գրատախտակի «լեզուն» | `api/teach.js` → `systemPrompt` |
| Ձայն (Azure Speech, հայերէն՝ Անահիտ / Հայկ) | `api/tts.js` |
| Պահոց (Postgres, աղիւսակներ `parzban_teachers`, `parzban_lessons`) | `api/_lib.js`, ստեղծուում են ինքնաշխատ |

Claude-ը պատասխանում է JSON տողերով (`page`, `step` = ասելիք + նկարելու գործողութիւններ, `continue` / `pause` / `end`)։ Կայքը իւրաքանչիւր քայլի ձայնը ստանում է Azure-ից ու նկարում է այնքան ժամանակ, որքան տեւում է խօսքը։

## Կարգաւորում Vercel-ում (Settings → Environment Variables)

| Փոփոխական | Ինչ է |
| --- | --- |
| `PARZBAN_KEY` | Կայքի մուտքի բանալին (ինքդ հնարիր երկար գաղտնաբառ)։ Առանց դրա ոչ ոք չի կարող օգտագործել քո Claude-ի ու Azure-ի վարկը։ |
| `ANTHROPIC_API_KEY` | console.anthropic.com → API Keys |
| `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | Azure Portal → Speech service → Keys and Endpoint (օր.՝ region `westeurope`) |
| `DATABASE_URL` | Vercel → Storage → Create Database → Neon (Postgres): միացնելուց յետոյ ինքն է աւելացնում `DATABASE_URL`-ը |
| `PARZBAN_MODEL` (ոչ պարտադիր) | Claude-ի մոդելը, լռելեայն `claude-sonnet-5-5` |

Փոփոխականներն աւելացնելուց յետոյ արա **Redeploy**։

## Տեղում աշխատեցնել

```bash
npm install
npx vercel dev        # http://localhost:3000, փոփոխականները՝ .env.local ֆայլում (git-ում չի գնում)
```

## Ինչպէս փոխել

- **Գոյներ ու տառատեսակներ.** `css/app.css`-ի սկզբում (`:root`), տախտակի մարկերների գոյները՝ `js/board.js` → `COLORS`։
- **Դասաւանդելու լռելեայն ոճ.** `api/teach.js` → «Teaching style» բաժինը։ Իւրաքանչիւր դասախօսի հրահանգները գերակայ են դրանից։
- **Ձայներ.** `js/app.js` → `VOICES` (Azure-ի ցանկացած `xx-XX-NameNeural` ձայն)։

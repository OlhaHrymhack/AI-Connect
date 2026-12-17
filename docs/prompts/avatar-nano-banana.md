# Nano Banana: кадри для аватара «Бабуся Галя»

Референс для кожного промпту: `Gemini_Generated_Image_d3190004d1f1d97d.jpeg` (базовий кадр, 1024×1024).
Генеруй кожен кадр окремим запитом з цим файлом як зображенням-референсом. Не продовжуй один чат: ідентичність «пливе».

## Спільний префікс (вставляй перед кожним промптом)

```
Use the attached photo as the exact reference. Keep IDENTICAL: the same elderly woman,
her face shape, wrinkles, skin texture, round glasses, floral headscarf, grey knitted
cardigan, kitchen background, camera position, framing, crop, lighting, color grading.
Do not move, rotate, zoom or rescale the head or the body. Output 1024x1024, same
composition pixel-for-pixel. Change ONLY the following, nothing else:
```

## Мінімальний набір (MVP, 7 кадрів)

| Файл | Що змінити (додати після префікса) |
|---|---|
| `blink_closed` | Both eyes fully closed in a relaxed natural blink, eyelids smooth, glasses unchanged. Mouth stays closed exactly as in the reference. |
| `mouth_a` | Mouth open moderately as if saying "a", slightly visible upper teeth, relaxed lips, jaw barely lowered. Eyes unchanged. |
| `mouth_o` | Lips rounded as if saying "o", small round opening. Eyes unchanged. |
| `mouth_e` | Lips slightly stretched sideways as if saying "e", teeth barely visible. Eyes unchanged. |
| `happy` | Warm broad closed-mouth smile, cheeks lifted, soft smile wrinkles around the eyes. Same head position. |
| `surprised` | Eyebrows raised, eyes a bit wider, mouth slightly open in a round "oh". Same head position. |
| `worried` | Inner eyebrows raised and drawn together, caring concerned look, lips slightly pressed with corners down. Same head position. |

## Розширення (після першої оцінки)

| Файл | Що змінити |
|---|---|
| `blink_half` | Eyes half-closed, eyelids halfway down. Mouth unchanged. |
| `mouth_small` | Lips slightly parted, tiny gap, no visible teeth. Eyes unchanged. |
| `happy_open` | Laughing smile with mouth open, teeth visible, eyes crinkled. |
| `thinking` | Eyes looking up and to the viewer's right, lips slightly pursed to one side, calm thoughtful look. |
| `listening` | Attentive gaze, eyebrows very slightly raised, small gentle closed smile. |

## Перевірка якості кадру (до використання)

- Накладання на базовий кадр у режимі різниці в `/avatar-lab` (діагностика) покаже зсув. Допустимий зсув голови: 0–2 px.
- Відхиляй кадр, якщо змінилися окуляри, хустка, зморшки або фон. Перегенеруй із тим самим промптом (результат щоразу різний).
- Зуби: природні для 72 років, без «голлівудської» білості.
- Рот і очі потрібні лише в області обличчя: решту кадру ми не використовуємо, тож дрібні зміни фону не страшні.
- Формат: PNG або JPEG максимальної якості, назви файлів як у таблиці.

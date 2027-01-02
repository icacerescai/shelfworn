# Shelfworn in Japanese

How the Japanese of the app is written, and why. It is written from the English with the screen in sight, and where a sentence sounds translated, the sentence changes and not the reader.

No one from Japan has read it yet, and a correction is welcome as an [issue](https://github.com/icacerescai/shelfworn/issues).

## Who it speaks to

Somebody with their own CDs, manga and books on the disk, who wants to see them on a shelf. They need not know about tags or codecs.

- **Polite and short**: です・ます in every whole sentence, and no more politeness than that. No お客様, no ご利用いただき, no あなた: Japanese leaves the person out.
- **A button, a tab or a switch is a noun or a plain verb**: 再生, 設定, 読む, 閉じる. Never してください on one.
- **The lists of keys and gestures are plain verbs too**, without a full stop: ページをめくる.
- **What went wrong says what happened and what to do**: 〜できませんでした。もう一度お試しください。 It does not apologise for each thing.
- No selling, no exclamation marks.

## How it is written

[Microsoft's guide for Japanese](https://aka.ms/japanese-styleguide), which its PDF dates 2022:

- Letters, figures, `?`, `:`, `()`, `%` and `...` are half width; `、` `。` `「」` are full width.
- A space between Japanese and half-width letters or figures: `CD 12 枚`, `Shelfworn を終了`. None beside `、` `。` or a bracket, nor before `?`, `:` and `%`.
- A long vowel at the end of a borrowed word is written: フォルダー, ブラウザー, コントローラー. ライブラリ has none.
- Two borrowed words in one have a space: ネットワーク フォルダー. ダークモード has none, as in Android and Windows today.
- A note or a hint of one sentence has no 。, as in the other languages; one with two or more has them all, but for the plain verbs of the guide, the keys and the gestures.
- What is pressed is named in `[ ]`. Titles, folders and the names of a place, such as 「本」 or 「床」, go in 「」: a folder can have a Japanese name, and then there is no space to tell it from the sentence.
- What goes on is said as going on, with its count in brackets: `読み込んでいます (3/12)`. 読み取りました is for what has ended.
- Figures are figures, with their counter: CDs 枚, books and comics 冊, songs 曲, files 個.

A text with something put in it is a whole sentence with its own order: `{all} 曲中 {n} 曲を再生できません`. Nothing is glued from pieces.

## The words that come back

| English | Japanese | Why |
|---|---|---|
| Shelfworn | Shelfworn | A name. Never シェルフウォーン |
| shelf | 棚 | 本棚 is only for books, and here there are CDs too |
| row, of the shelf | 段 | What a bookcase has. 行 is a line of text |
| case | ケース | |
| lid | ふた | What one says of a CD case. カバー would be the jacket |
| disc, as a thing on the shelf | CD | What one has and counts: CD 12 枚. ディスク there sounds like a drive |
| disc, the round thing | ディスク | What is turned by hand, inside its case |
| disc art | 盤面 | The printed side, as CD makers and collectors say |
| album | アルバム | In the search and the order: the work, not the thing |
| cover | ジャケット (CD), 表紙 (book) | Two words in Japanese; the English has one |
| sleeve | ジャケット | |
| spine | 背表紙 | Of books, and understood for a case |
| volume, of a series | 巻 | 前の巻, 次の巻. Where it is any book or comic, 本 |
| volume, of sound | 音量 | As Windows and Android |
| vibration | 振動 | バイブレーション is Android's, and three times as long |
| comic | コミック | The word of a bookshop's shelf, and it takes in those of other countries. マンガ is said beside it where a folder is asked for. Doubtful |
| book | 本 | 書籍 is for a shop or an office |
| collection | コレクション | |
| library | ライブラリ | Hardly used: it is the collection |
| folder | フォルダー | Windows and NeeView |
| view | 表示形式 | 表示 alone is also showing, and full screen; 並べ方 is too near 並び順, the order |
| Cascade, Wave, Shelf, Crate, Floor | 重ね, 波, 棚, 箱, 床 | Things one sees. カスケード, ウェーブ, シェルフ, ボックス, フロア are three times as long and do not fit on a telephone. Doubtful |
| zoom | 拡大, and 拡大、縮小する where it goes both ways | |
| read | 読む | |
| reading, as a section | 読書 | |
| chapters | 目次 | The list of them is a table of contents |
| lyrics | 歌詞 | |
| inspect, in your hand | 手に取る | What one does in a shop. 検査 and 調べる are for a machine |
| signs of use | 使用感 | What a second-hand shop writes of a CD with some marks. 傷 and 汚れ are defects, 摩耗 is a machine part's |
| wear: none, natural, a lot | 使用感の強さ: なし, 自然, 強め | |
| right to left, left to right | 右開き, 左開き | A book opens to one side; NeeView says so too. Where it is asked, 右から左へ goes with it, as people mix the two up. Doubtful |
| a crash | 停止しました | Android's word. 終了しました is what one does oneself |
| publisher, of a signature | 発行元 | As Windows and Chrome. 作者 is the author of a book |
| WebView | Android システムの WebView | Its name in Google Play in Japan, seen in January 2027 |
| binding, soft or hard | 装丁 | 表紙 is the picture |
| sections, of Settings | カテゴリ | 項目 is one row |
| shuffle | シャッフル | |
| at random | ランダムに | |
| sort by | 並べ替え | Windows |
| Settings | 設定 | |
| About | アプリ情報 | As Android |
| updates | アップデート | 更新 is the button that reads the folders again |
| telemetry | 利用状況の送信 | テレメトリ is hardly known, and this says what it does |
| online lookups | オンライン検索 | |
| D-pad | 十字キー | Not of one brand |
| full screen | 全画面表示 | Windows |

## The letters

No Japanese font comes with the app: one with all it takes weighs from 2 to 9 MB for each weight. They are the system's.

| | Windows | Android |
|---|---|---|
| The page | Yu Gothic UI | Noto Sans CJK JP |
| Spines, lids and discs, in the canvas | Yu Gothic UI | Noto Sans CJK, in the cut of the telephone's language |
| The covers made for a book without one | Yu Mincho, or Yu Gothic UI without it | Noto Serif CJK, or Noto Sans CJK |

`lang="ja"` on the page makes the browser take the Japanese cut of 直, 骨 or 海 and not the Chinese one. A canvas has no language, so there the Japanese font is named before the Chinese ones (`src/lettering.js`).

A PDF that only names its Japanese font needs the tables of Adobe to know which character each code is. The Japanese ones of pdf.js go with the app, 0.4 MB.

## Titles on a spine

Today a Japanese title is laid on its side, as a Latin one. On a spine from Japan each letter stands upright, one under another; ー, brackets and 、。 turn or move to their place, and a short Latin word or a number of two figures goes upright in the room of one letter. A canvas does not write downwards, so it has to be drawn letter by letter. It is not done.

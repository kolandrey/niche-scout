// Справочники: начала названий, случайные ниши, ключи тем по умолчанию.
export const TITLE_STARTS = [
  'the rise and fall of', 'the dark truth about', 'what happened to', 'why nobody talks about', 'the untold story of', 'the secret history of',
  'how did', 'why did', 'the real reason', 'what they never told you about', 'the hidden meaning of', 'the strange case of',
  'the mystery of', 'inside the', 'the forgotten', 'the last days of', 'the moment that changed', 'everything you know about',
  'the truth behind', 'the lost', 'the most dangerous', 'the biggest mistake of', 'what really happened in', 'the shocking story of',
  'why everyone is wrong about', 'the end of', 'the birth of', 'the man who', 'the woman who', 'the day', 'how one', 'the curse of',
  'the legend of', 'the science of', 'the psychology of', 'the economics of', 'the history of', 'a day in the life of', 'life inside',
  'the collapse of', 'the scandal of', 'the cover-up of', 'the hidden world of', 'the evolution of', 'the origins of', 'the fall of',
  'the war that', 'the empire that', 'the city that', 'the book that', 'the prophecy of', 'the betrayal of', 'the return of', 'the price of',
  'why you should never', 'what if', 'the weirdest', 'the creepiest', 'the saddest', 'the most powerful', 'the greatest',
  'what scientists found in', 'what archaeologists discovered', 'banned', 'forbidden', 'hidden', 'lost', 'unsolved', 'declassified',
  'the real story of', 'the wild history of', 'the brutal reality of', 'the insane story of', 'how it all went wrong for',
  'the downfall of', 'the genius of', 'the madness of', 'the tragedy of', 'the comeback of', 'the strange life of', 'the final hours of',
  'the bizarre', 'what it was like to', 'the untold truth of', 'the conspiracy of', 'the mystery behind', 'the unexplained',
  'why scientists can’t explain', 'the paradox of', 'the problem with', 'the rise of', 'the decline of', 'the reign of', 'the secret of', 'the dark side of',
];

export const RANDOM_NICHES = [
  'история древнего Рима', 'тайны океана', 'забытые цивилизации', 'жизнь в Средневековье', 'психология манипуляций', 'тру-крайм 90-х',
  'истории из Библии', 'необъяснимые явления', 'биографии великих людей', 'катастрофы и аварии', 'истории про свекровь', 'военная история WW2',
  'философия стоицизма', 'космос простыми словами', 'эволюция животных', 'загадки египетских пирамид', 'шпионы холодной войны', 'пираты',
  'викинги', 'самураи', 'мифология Греции', 'скандинавская мифология', 'история денег', 'распад империй', 'заброшенные места',
  'странные законы стран', 'жизнь в СССР', 'гениальные изобретения', 'медицина прошлого', 'тёмная сторона знаменитостей', 'выживание в дикой природе',
  'истории наследства', 'семейные драмы', 'AI-анимация сказок', 'истории для сна', 'экономика простыми словами', 'геополитика на картах', 'история еды',
  'загадочные исчезновения', 'древние технологии', 'жизнь королей', 'монахи и монастыри', 'ангелы и демоны', 'книга Еноха', 'апокалипсис в религиях',
];

export const DEFAULT_TOPIC_KEYS = {
  'История': ['roman empire', 'medieval europe', 'ancient egypt'],
  'Тру-крайм': ['unsolved cases', 'serial killer', 'cold case'],
  'Библейские истории': ['bible stories', 'book of enoch', 'old testament'],
  'Мистика': ['paranormal', 'unexplained mysteries', 'ancient aliens'],
  'Психология': ['dark psychology', 'narcissist', 'stoicism'],
  'Наука': ['evolution', 'deep ocean', 'black holes'],
  'Геополитика': ['geopolitics', 'cold war', 'empires'],
  'AI-анимация': ['ai animation', 'ai cartoon story', 'ai history animation'],
};

// Примерный доход автора с 1000 просмотров (RPM, $) по языку зрителей — грубые средние по открытым отчётам авторов.
// Для России реклама YouTube почти не монетизируется — отсюда низкая цифра.
export const RPM_LANG = { en: 5.5, de: 6, fr: 3.5, nl: 4.5, it: 3, es: 1.8, pt: 1.5, pl: 1.6, ru: 0.45, uk: 0.6, ja: 3, ko: 2.5, ar: 1.2, hi: 0.5, tr: 0.8, id: 0.7, vi: 0.5, th: 1, zh: 2 };
// Множители темы (по словам в названии)
export const RPM_TOPIC = [
  [/crypto|bitcoin|invest|stock|finance|money|крипт|биткоин|инвест|акци|финанс|деньг/i, 2.5],
  [/tech|software|ai tool|laptop|phone|smartphone|технолог|смартфон|ноутбук/i, 1.6],
  [/business|marketing|career|бизнес|маркетинг|карьер/i, 1.8],
  [/history|documentary|science|psycholog|истори|документ|наук|психолог/i, 1.2],
  [/kids|cartoon|nursery|детск|мультик|для детей/i, 0.5],
  [/minecraft|fortnite|roblox|gameplay|игр[аы]|прохождени/i, 0.7],
  [/sleep|asmr|для сна|асмр/i, 0.9],
];

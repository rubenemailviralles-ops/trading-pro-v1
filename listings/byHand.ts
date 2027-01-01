/** Meme coins on Binance, in case the lists of meme coins can't be read or miss one. */
export const MEMES = [
  'DOGE', 'SHIB', 'PEPE', 'FLOKI', 'BONK', 'WIF', 'BOME', 'MEME', 'TURBO', 'NEIRO', '1MBABYDOGE', 'DOGS', 'PNUT', 'ACT', 'PENGU', 'TRUMP', '1000CAT', '1000SATS', 'PEOPLE',
  '1000CHEEMS', 'TST', 'BROCCOLI714', 'BANANAS31', 'TUT', 'MUBARAK', 'GIGGLE', '币安人生', 'MARSCOIN', 'DEGEN', 'POPCAT', 'MOG', 'BRETT', 'FARTCOIN', 'SPX', 'GOAT', 'MOODENG', 'MEW', 'SNEK', 'TOSHI',
];

/** Coins that share a name with a meme coin but are something else. */
export const NOT_MEMES = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA'];

/** Names of share tokens that are not listed in the US, where their ticker can belong to another company. */
export const SHARE_NAMES: Record<string, string> = {
  BRKBB: 'Berkshire Hathaway', TENCENTB: 'Tencent', MINIMAXB: 'MiniMax', ZHIPUB: 'Zhipu AI', XIAOMIB: 'Xiaomi', ZHONGJIB: 'Zhongji Innolight',
  GIGADEVB: 'GigaDevice', POPMARTB: 'Pop Mart', KUAISHOUB: 'Kuaishou', MEITUANB: 'Meituan', BYDB: 'BYD',
};

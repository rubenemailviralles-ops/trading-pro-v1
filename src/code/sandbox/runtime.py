"""Runs Python of the user inside a closed box, with the candles of the chart. Gives back plain numbers.

The libraries that trading code asks for, and that cannot be loaded there, are stood in for by small ones below.
"""
import builtins, inspect, io, json, math, re, sys, types

import numpy as np
import pandas as pd

_made = {}


def _fresh():
    _made.clear()
    _made.update(title='', lines=[], levels=[], events={}, trades=[], notes=[], isStrategy=False, isOverlay=None)


_SIDES = {
    'buy': ('buy', 'long', 'enterlong', 'longentry', 'bull', 'bullish', 'entrylong', 'golongsignal', 'goldencross'),
    'sell': ('sell', 'short', 'entershort', 'shortentry', 'bear', 'bearish', 'entryshort', 'deathcross'),
    'close-buy': ('exitlong', 'closelong', 'longexit', 'closebuy', 'exit'),
    'close-sell': ('exitshort', 'closeshort', 'shortexit', 'closesell', 'cover'),
}


def _side(word):
    key = re.sub(r'[^a-z]', '', str(word).lower())
    key = re.sub(r'(signals?|entries|entry|cond(ition)?)$', '', key) or key
    return next((side for side, words in _SIDES.items() if key in words), None)


def _floats(values, count):
    try:
        out = pd.to_numeric(pd.Series(np.asarray(values).ravel()), errors='coerce').astype(float).to_numpy()
    except Exception:
        return None
    return np.concatenate([np.full(count - len(out), np.nan), out]) if len(out) < count else out[-count:]


def _mark(title, side, at):
    event = _made['events'].setdefault(str(title), {'title': str(title), 'side': side, 'at': set()})
    event['at'].update(int(i) for i in at)


def _line(title, values, color='', style='', overlay=None):
    values = _floats(values, _count())
    if values is None or not np.isfinite(values).any() or any(line['title'] == str(title) for line in _made['lines']):
        return
    _made['lines'].append({'title': str(title), 'color': color or '', 'style': style, 'width': 1, 'overlay': overlay, 'values': values})


_candles = None


def _count():
    return len(_candles)


# --- Technical analysis, as TA-Lib works it out ---------------------------------

def _np(x):
    return np.asarray(x, dtype=float)


def _valid(x):
    bad = np.flatnonzero(np.isfinite(x))
    return bad[0] if len(bad) else len(x)


def _ema(x, n, k=None):
    x = _np(x)
    out = np.full(len(x), np.nan)
    start = _valid(x) + n - 1
    if start >= len(x):
        return out
    k = 2 / (n + 1) if k is None else k
    v = np.mean(x[start - n + 1:start + 1])
    out[start] = v
    for i in range(start + 1, len(x)):
        v += k * (x[i] - v)
        out[i] = v
    return out


def _roll(x, n, how):
    return getattr(pd.Series(_np(x)).rolling(int(n)), how)().to_numpy()


def _sma(x, n):
    return _roll(x, n, 'mean')


def _wma(x, n):
    w = np.arange(1, n + 1)
    return pd.Series(_np(x)).rolling(int(n)).apply(lambda v: np.dot(v, w) / w.sum(), raw=True).to_numpy()


def _tr(h, l, c):
    h, l, c = _np(h), _np(l), _np(c)
    p = np.concatenate([[np.nan], c[:-1]])
    out = np.fmax(h - l, np.fmax(np.abs(h - p), np.abs(l - p)))
    out[0] = np.nan
    return out


def _atr(h, l, c, n=14):
    return _ema(_tr(h, l, c), n, 1 / n)


def _rsi(x, n=14):
    x = _np(x)
    d = np.concatenate([[np.nan], np.diff(x)])
    u, l = _ema(np.where(np.isnan(d), np.nan, np.maximum(d, 0)), n, 1 / n), _ema(np.where(np.isnan(d), np.nan, np.maximum(-d, 0)), n, 1 / n)
    with np.errstate(all='ignore'):
        return np.where(u + l == 0, 0, 100 * u / (u + l)) + 0 * u


def _adx(h, l, c, n=14):
    h, l = _np(h), _np(l)
    up, down = np.concatenate([[np.nan], np.diff(h)]), np.concatenate([[np.nan], -np.diff(l)])
    p = np.where(np.isnan(up), np.nan, np.where((up > down) & (up > 0), up, 0))
    m = np.where(np.isnan(up), np.nan, np.where((down > up) & (down > 0), down, 0))
    t = _ema(_tr(h, l, c), n, 1 / n)
    with np.errstate(all='ignore'):
        p, m = 100 * _ema(p, n, 1 / n) / t, 100 * _ema(m, n, 1 / n) / t
        dx = 100 * np.abs(p - m) / (p + m)
    return _ema(dx, n, 1 / n), p, m


def _sar(h, l, step=0.02, most=0.2):
    h, l = _np(h), _np(l)
    out = np.full(len(h), np.nan)
    if len(h) < 2:
        return out
    up, af = h[1] + l[1] > h[0] + l[0], step
    sar, ep = (l[0], h[1]) if up else (h[0], l[1])
    for i in range(1, len(h)):
        if i > 1:
            sar += af * (ep - sar)
            sar = min(sar, l[i - 1], l[i - 2]) if up else max(sar, h[i - 1], h[i - 2])
        if (l[i] < sar) if up else (h[i] > sar):
            up, sar, af = not up, ep, step
            ep = h[i] if up else l[i]
        elif (h[i] > ep) if up else (l[i] < ep):
            ep, af = (h[i] if up else l[i]), min(af + step, most)
        out[i] = sar
    return out


def _supertrend(h, l, c, n=10, k=3.0):
    h, l, c = _np(h), _np(l), _np(c)
    t, mid = _atr(h, l, c, n), (h + l) / 2
    line, way = np.full(len(c), np.nan), np.ones(len(c))
    u, d = mid + k * t, mid - k * t
    for i in range(1, len(c)):
        if not np.isfinite(t[i]):
            continue
        if np.isfinite(u[i - 1]) and not (u[i] < u[i - 1] or c[i - 1] > u[i - 1]):
            u[i] = u[i - 1]
        if np.isfinite(d[i - 1]) and not (d[i] > d[i - 1] or c[i - 1] < d[i - 1]):
            d[i] = d[i - 1]
        way[i] = way[i - 1]
        if np.isfinite(u[i - 1]) and c[i] > u[i - 1]:
            way[i] = 1
        elif np.isfinite(d[i - 1]) and c[i] < d[i - 1]:
            way[i] = -1
        line[i] = d[i] if way[i] > 0 else u[i]
    return line, way


def _stoch(h, l, c, k=14, smooth=3, d=3):
    low, high = _roll(l, k, 'min'), _roll(h, k, 'max')
    with np.errstate(all='ignore'):
        raw = 100 * (_np(c) - low) / (high - low)
    slow = _sma(raw, smooth) if smooth > 1 else raw
    return slow, _sma(slow, d)


def _cci(h, l, c, n=14):
    t = (_np(h) + _np(l) + _np(c)) / 3
    s = pd.Series(t).rolling(n)
    return ((t - s.mean()) / (0.015 * s.apply(lambda v: np.abs(v - v.mean()).mean(), raw=True))).to_numpy()


def _mfi(h, l, c, v, n=14):
    t = (_np(h) + _np(l) + _np(c)) / 3
    flow, d = t * _np(v), np.concatenate([[np.nan], np.diff(t)])
    u, w = _roll(np.where(d > 0, flow, 0), n, 'sum'), _roll(np.where(d < 0, flow, 0), n, 'sum')
    with np.errstate(all='ignore'):
        return 100 * u / (u + w)


def _obv(c, v):
    c, v = _np(c), _np(v)
    return np.concatenate([[v[0]], np.sign(np.diff(c)) * v[1:]]).cumsum()


def _linreg(x, n):
    k = np.arange(n)
    return pd.Series(_np(x)).rolling(n).apply(lambda v: np.polyval(np.polyfit(k, v, 1), n - 1), raw=True).to_numpy()


def _hma(x, n):
    return _wma(2 * _wma(x, n // 2) - _wma(x, n), int(math.sqrt(n)))


def _kama(x, n=10, fast=2, slow=30):
    x = _np(x)
    out = np.full(len(x), np.nan)
    if len(x) <= n:
        return out
    v = x[n - 1]
    for i in range(n, len(x)):
        noise = np.abs(np.diff(x[i - n:i + 1])).sum()
        e = abs(x[i] - x[i - n]) / noise if noise else 0
        v += (e * (2 / (fast + 1) - 2 / (slow + 1)) + 2 / (slow + 1)) ** 2 * (x[i] - v)
        out[i] = v
    return out


def _module(name, **things):
    made = types.ModuleType(name)
    made.__dict__.update(things)
    sys.modules[name] = made
    return made


def _same(f):
    """Gives a Series back for a Series, as TA-Lib does"""
    def run(*args, **settings):
        index = next((a.index for a in args if isinstance(a, pd.Series)), None)
        args = [a.to_numpy(dtype=float) if isinstance(a, pd.Series) else a for a in args]
        out = f(*args, **settings)
        if index is None:
            return out
        return tuple(pd.Series(o, index=index) for o in out) if isinstance(out, tuple) else pd.Series(out, index=index)
    return run


def _talib():
    T = {}
    T['SMA'] = lambda x, timeperiod=30: _sma(x, timeperiod)
    T['EMA'] = lambda x, timeperiod=30: _ema(x, timeperiod)
    T['WMA'] = lambda x, timeperiod=30: _wma(x, timeperiod)
    T['DEMA'] = lambda x, timeperiod=30: 2 * _ema(x, timeperiod) - _ema(_ema(x, timeperiod), timeperiod)

    def tema(x, timeperiod=30):
        a = _ema(x, timeperiod); b = _ema(a, timeperiod)
        return 3 * a - 3 * b + _ema(b, timeperiod)
    T['TEMA'] = tema
    T['KAMA'] = lambda x, timeperiod=30: _kama(x, timeperiod)
    T['MA'] = lambda x, timeperiod=30, matype=0: (_ema if matype == 1 else _wma if matype == 2 else _sma)(x, timeperiod)
    T['RSI'] = lambda x, timeperiod=14: _rsi(x, timeperiod)
    T['ATR'] = lambda h, l, c, timeperiod=14: _atr(h, l, c, timeperiod)
    T['NATR'] = lambda h, l, c, timeperiod=14: 100 * _atr(h, l, c, timeperiod) / _np(c)
    T['TRANGE'] = _tr

    def macd(x, fastperiod=12, slowperiod=26, signalperiod=9):
        m = _ema(x, fastperiod) - _ema(x, slowperiod); s = _ema(m, signalperiod)
        return np.where(np.isnan(s), np.nan, m), s, m - s
    T['MACD'] = macd

    def bands(x, timeperiod=5, nbdevup=2, nbdevdn=2, matype=0):
        m = T['MA'](x, timeperiod, matype); d = pd.Series(_np(x)).rolling(timeperiod).std(ddof=0).to_numpy()
        return m + nbdevup * d, m, m - nbdevdn * d
    T['BBANDS'] = bands
    T['STOCH'] = lambda h, l, c, fastk_period=5, slowk_period=3, slowk_matype=0, slowd_period=3, slowd_matype=0: _stoch(h, l, c, fastk_period, slowk_period, slowd_period)
    T['STOCHF'] = lambda h, l, c, fastk_period=5, fastd_period=3, fastd_matype=0: _stoch(h, l, c, fastk_period, 1, fastd_period)

    def stochrsi(x, timeperiod=14, fastk_period=5, fastd_period=3, fastd_matype=0):
        r = _rsi(x, timeperiod)
        return _stoch(r, r, r, fastk_period, 1, fastd_period)
    T['STOCHRSI'] = stochrsi
    T['ADX'] = lambda h, l, c, timeperiod=14: _adx(h, l, c, timeperiod)[0]
    T['PLUS_DI'] = lambda h, l, c, timeperiod=14: _adx(h, l, c, timeperiod)[1]
    T['MINUS_DI'] = lambda h, l, c, timeperiod=14: _adx(h, l, c, timeperiod)[2]
    T['CCI'] = lambda h, l, c, timeperiod=14: _cci(h, l, c, timeperiod)
    T['WILLR'] = lambda h, l, c, timeperiod=14: -100 * (_roll(h, timeperiod, 'max') - _np(c)) / (_roll(h, timeperiod, 'max') - _roll(l, timeperiod, 'min'))
    T['MFI'] = lambda h, l, c, v, timeperiod=14: _mfi(h, l, c, v, timeperiod)
    T['OBV'] = _obv
    T['SAR'] = lambda h, l, acceleration=0.02, maximum=0.2: _sar(h, l, acceleration, maximum)
    T['MAX'] = lambda x, timeperiod=30: _roll(x, timeperiod, 'max')
    T['MIN'] = lambda x, timeperiod=30: _roll(x, timeperiod, 'min')
    T['SUM'] = lambda x, timeperiod=30: _roll(x, timeperiod, 'sum')
    T['STDDEV'] = lambda x, timeperiod=5, nbdev=1: nbdev * pd.Series(_np(x)).rolling(timeperiod).std(ddof=0).to_numpy()
    T['MOM'] = lambda x, timeperiod=10: pd.Series(_np(x)).diff(timeperiod).to_numpy()
    T['ROC'] = lambda x, timeperiod=10: 100 * pd.Series(_np(x)).pct_change(timeperiod).to_numpy()
    T['LINEARREG'] = lambda x, timeperiod=14: _linreg(x, timeperiod)

    def aroon(h, l, timeperiod=14):
        n = timeperiod
        u = pd.Series(_np(h)).rolling(n + 1).apply(lambda v: 100 * (n - np.argmax(v[::-1])) / n, raw=True).to_numpy()
        return pd.Series(_np(l)).rolling(n + 1).apply(lambda v: 100 * (n - np.argmin(v[::-1])) / n, raw=True).to_numpy(), u
    T['AROON'] = aroon
    wrapped = {name: _same(f) for name, f in T.items()}
    made = _module('talib', **wrapped)

    def abstract(name):
        takes = {'ATR': 'hlc', 'NATR': 'hlc', 'ADX': 'hlc', 'PLUS_DI': 'hlc', 'MINUS_DI': 'hlc', 'CCI': 'hlc', 'WILLR': 'hlc', 'STOCH': 'hlc', 'STOCHF': 'hlc', 'TRANGE': 'hlc', 'MFI': 'hlcv', 'OBV': 'cv', 'SAR': 'hl', 'AROON': 'hl'}.get(name, 'c')
        words = {'h': 'high', 'l': 'low', 'c': 'close', 'v': 'volume', 'o': 'open'}
        outs = {'MACD': ('macd', 'macdsignal', 'macdhist'), 'BBANDS': ('upperband', 'middleband', 'lowerband'), 'STOCH': ('slowk', 'slowd'), 'STOCHF': ('fastk', 'fastd'), 'STOCHRSI': ('fastk', 'fastd'), 'AROON': ('aroondown', 'aroonup')}.get(name)

        def run(df, *args, price=None, **settings):
            if isinstance(df, (pd.Series, np.ndarray)):
                return wrapped[name](df, *args, **settings)
            found = {str(c).lower(): df[c] for c in df.columns}
            out = wrapped[name](*[found[words[t] if not (price and t == 'c') else price] for t in takes], *args, **settings)
            return pd.DataFrame(dict(zip(outs, out))) if outs else out
        return run
    abs_ = _module('talib.abstract', **{name: abstract(name) for name in T})
    made.abstract = abs_
    made.MA_Type = types.SimpleNamespace(SMA=0, EMA=1, WMA=2)


def _column(df, name):
    return next((df[c] for c in df.columns if str(c).lower() == name), None)


def _pandas_ta():
    def series(values, like, name):
        return pd.Series(values, index=like.index, name=name)
    F = {}
    F['sma'] = lambda close, length=10, **_: series(_sma(close, length), close, f'SMA_{length}')
    F['ema'] = lambda close, length=10, **_: series(_ema(close, length), close, f'EMA_{length}')
    F['rma'] = lambda close, length=10, **_: series(_ema(close, length, 1 / length), close, f'RMA_{length}')
    F['wma'] = lambda close, length=10, **_: series(_wma(close, length), close, f'WMA_{length}')
    F['hma'] = lambda close, length=10, **_: series(_hma(close, length), close, f'HMA_{length}')
    F['kama'] = lambda close, length=10, fast=2, slow=30, **_: series(_kama(close, length, fast, slow), close, f'KAMA_{length}_{fast}_{slow}')
    F['rsi'] = lambda close, length=14, **_: series(_rsi(close, length), close, f'RSI_{length}')
    F['atr'] = lambda high, low, close, length=14, **_: series(_atr(high, low, close, length), close, f'ATRr_{length}')
    F['true_range'] = lambda high, low, close, **_: series(_tr(high, low, close), close, 'TRUERANGE_1')
    F['cci'] = lambda high, low, close, length=14, **_: series(_cci(high, low, close, length), close, f'CCI_{length}_0.015')
    F['mfi'] = lambda high, low, close, volume, length=14, **_: series(_mfi(high, low, close, volume, length), close, f'MFI_{length}')
    F['obv'] = lambda close, volume, **_: series(_obv(close, volume), close, 'OBV')
    F['roc'] = lambda close, length=10, **_: series(100 * _np(close.pct_change(length)), close, f'ROC_{length}')
    F['mom'] = lambda close, length=10, **_: series(_np(close.diff(length)), close, f'MOM_{length}')
    F['stdev'] = lambda close, length=30, ddof=1, **_: series(close.rolling(length).std(ddof=ddof), close, f'STDEV_{length}')
    F['linreg'] = lambda close, length=14, **_: series(_linreg(close, length), close, f'LR_{length}')
    F['willr'] = lambda high, low, close, length=14, **_: series(-100 * (high.rolling(length).max() - close) / (high.rolling(length).max() - low.rolling(length).min()), close, f'WILLR_{length}')

    def frame(like, **columns):
        return pd.DataFrame({k: np.asarray(v, dtype=float) for k, v in columns.items()}, index=like.index)

    def macd(close, fast=12, slow=26, signal=9, **_):
        m = _ema(close, fast) - _ema(close, slow); s = _ema(m, signal); e = f'{fast}_{slow}_{signal}'
        return frame(close, **{f'MACD_{e}': m, f'MACDh_{e}': m - s, f'MACDs_{e}': s})
    F['macd'] = macd

    def bbands(close, length=5, std=2.0, ddof=0, **_):
        m, d = _sma(close, length), close.rolling(length).std(ddof=ddof).to_numpy(); e = f'{length}_{float(std)}'
        lo, up = m - std * d, m + std * d
        return frame(close, **{f'BBL_{e}': lo, f'BBM_{e}': m, f'BBU_{e}': up, f'BBB_{e}': 100 * (up - lo) / m, f'BBP_{e}': (_np(close) - lo) / (up - lo)})
    F['bbands'] = bbands

    def stoch(high, low, close, k=14, d=3, smooth_k=3, **_):
        a, b = _stoch(high, low, close, k, smooth_k, d); e = f'{k}_{d}_{smooth_k}'
        return frame(close, **{f'STOCHk_{e}': a, f'STOCHd_{e}': b})
    F['stoch'] = stoch

    def stochrsi(close, length=14, rsi_length=14, k=3, d=3, **_):
        r = _rsi(close, rsi_length); a, b = _stoch(r, r, r, length, k, d); e = f'{length}_{rsi_length}_{k}_{d}'
        return frame(close, **{f'STOCHRSIk_{e}': a, f'STOCHRSId_{e}': b})
    F['stochrsi'] = stochrsi

    def adx(high, low, close, length=14, **_):
        a, p, m = _adx(high, low, close, length)
        return frame(close, **{f'ADX_{length}': a, f'DMP_{length}': p, f'DMN_{length}': m})
    F['adx'] = adx

    def supertrend(high, low, close, length=7, multiplier=3.0, **_):
        v, w = _supertrend(high, low, close, length, multiplier); e = f'{length}_{float(multiplier)}'
        return frame(close, **{f'SUPERT_{e}': v, f'SUPERTd_{e}': w, f'SUPERTl_{e}': np.where(w > 0, v, np.nan), f'SUPERTs_{e}': np.where(w < 0, v, np.nan)})
    F['supertrend'] = supertrend

    def donchian(high, low, lower_length=20, upper_length=20, **_):
        l, u = low.rolling(lower_length).min(), high.rolling(upper_length).max(); e = f'{lower_length}_{upper_length}'
        return frame(high, **{f'DCL_{e}': l, f'DCM_{e}': (l + u) / 2, f'DCU_{e}': u})
    F['donchian'] = donchian

    def kc(high, low, close, length=20, scalar=2, **_):
        m, r = _ema(close, length), _ema(_tr(high, low, close), length); e = f'{length}_{scalar}'
        return frame(close, **{f'KCLe_{e}': m - scalar * r, f'KCBe_{e}': m, f'KCUe_{e}': m + scalar * r})
    F['kc'] = kc

    def psar(high, low, close=None, af0=0.02, af=0.02, max_af=0.2, **_):
        s = _sar(high, low, af, max_af); m = (_np(high) + _np(low)) / 2; e = f'{af}_{max_af}'
        return frame(high, **{f'PSARl_{e}': np.where(s < m, s, np.nan), f'PSARs_{e}': np.where(s >= m, s, np.nan)})
    F['psar'] = psar

    def vwap(high, low, close, volume, **_):
        t, day = (high + low + close) / 3, close.index.normalize()
        return series((t * volume).groupby(day).cumsum() / volume.groupby(day).cumsum(), close, 'VWAP_D')
    F['vwap'] = vwap

    def cross(a, b, above=True, **_):
        b = b if isinstance(b, pd.Series) else pd.Series(b, index=a.index)
        now = (a > b) & (a.shift() <= b.shift()) if above else (a < b) & (a.shift() >= b.shift())
        return now.astype(int)
    F['cross'] = cross
    made = _module('pandas_ta', **F)
    sys.modules['pandas_ta_classic'] = made

    class Accessor:
        def __init__(self, df):
            self._df = df

        def __getattr__(self, name):
            f = F.get(name)
            if f is None:
                raise AttributeError(f'pandas_ta.{name} is not available here')

            def run(*args, append=False, close=None, **settings):
                takes = [p for p in inspect.signature(f).parameters]
                given = {k: _column(self._df, k) for k in ('open', 'high', 'low', 'close', 'volume') if k in takes}
                if isinstance(close, str):
                    given['close'] = self._df[close]
                elif close is not None:
                    given['close'] = close
                rest = [t for t in takes if t not in given and t != '_']
                out = f(**given, **dict(zip(rest, args)), **settings)
                if append:
                    for c in (out.columns if isinstance(out, pd.DataFrame) else [out.name]):
                        self._df[c] = out[c] if isinstance(out, pd.DataFrame) else out
                return out
            return run
    pd.DataFrame.ta = property(Accessor)


def _ta():
    """The library “ta”, with a class for each indicator"""
    def of(make):
        class One:
            def __init__(self, *args, **settings):
                settings.pop('fillna', None)
                self._out = make(*args, **settings)

            def __getattr__(self, name):
                if name.startswith('_') or name not in self._out:
                    raise AttributeError(name)
                return lambda: self._out[name]
        return One

    def ser(like, **columns):
        return {k: pd.Series(np.asarray(v, dtype=float), index=like.index) for k, v in columns.items()}

    def macd(close, window_slow=26, window_fast=12, window_sign=9):
        m = _ema(close, window_fast) - _ema(close, window_slow); s = _ema(m, window_sign)
        return ser(close, macd=m, macd_signal=s, macd_diff=m - s)

    def bands(close, window=20, window_dev=2):
        m, d = _sma(close, window), close.rolling(window).std(ddof=0).to_numpy()
        up, lo = m + window_dev * d, m - window_dev * d
        return ser(close, bollinger_mavg=m, bollinger_hband=up, bollinger_lband=lo, bollinger_pband=(_np(close) - lo) / (up - lo), bollinger_wband=100 * (up - lo) / m)

    def adx(high, low, close, window=14):
        a, p, m = _adx(high, low, close, window)
        return ser(close, adx=a, adx_pos=p, adx_neg=m)

    def stoch(high, low, close, window=14, smooth_window=3):
        k, d = _stoch(high, low, close, window, 1, smooth_window)
        return ser(close, stoch=k, stoch_signal=d)

    def ichimoku(high, low, window1=9, window2=26, window3=52, visual=False):
        mid = lambda n: (high.rolling(n).max() + low.rolling(n).min()) / 2
        a, b = mid(window1), mid(window2)
        move = window2 if visual else 0
        return ser(high, ichimoku_conversion_line=a, ichimoku_base_line=b, ichimoku_a=((a + b) / 2).shift(move), ichimoku_b=mid(window3).shift(move))
    trend = _module('ta.trend', SMAIndicator=of(lambda close, window=14: ser(close, sma_indicator=_sma(close, window))), EMAIndicator=of(lambda close, window=14: ser(close, ema_indicator=_ema(close, window))), WMAIndicator=of(lambda close, window=9: ser(close, wma=_wma(close, window))), MACD=of(macd), ADXIndicator=of(adx), CCIIndicator=of(lambda high, low, close, window=20, constant=0.015: ser(close, cci=_cci(high, low, close, window))), IchimokuIndicator=of(ichimoku), PSARIndicator=of(lambda high, low, close, step=0.02, max_step=0.2: ser(close, psar=_sar(high, low, step, max_step))),
                    sma_indicator=lambda close, window=12, fillna=False: pd.Series(_sma(close, window), index=close.index), ema_indicator=lambda close, window=12, fillna=False: pd.Series(_ema(close, window), index=close.index), macd=lambda close, **k: macd(close, **k)['macd'], macd_signal=lambda close, **k: macd(close, **k)['macd_signal'], macd_diff=lambda close, **k: macd(close, **k)['macd_diff'], adx=lambda h, l, c, window=14, fillna=False: adx(h, l, c, window)['adx'])
    momentum = _module('ta.momentum', RSIIndicator=of(lambda close, window=14: ser(close, rsi=_rsi(close, window))), StochasticOscillator=of(stoch), ROCIndicator=of(lambda close, window=12: ser(close, roc=100 * close.pct_change(window))), WilliamsRIndicator=of(lambda high, low, close, lbp=14: ser(close, williams_r=-100 * (high.rolling(lbp).max() - close) / (high.rolling(lbp).max() - low.rolling(lbp).min()))), rsi=lambda close, window=14, fillna=False: pd.Series(_rsi(close, window), index=close.index), stoch=lambda high, low, close, window=14, smooth_window=3, fillna=False: stoch(high, low, close, window, smooth_window)['stoch'])
    volatility = _module('ta.volatility', BollingerBands=of(bands), AverageTrueRange=of(lambda high, low, close, window=14: ser(close, average_true_range=_atr(high, low, close, window))), average_true_range=lambda high, low, close, window=14, fillna=False: pd.Series(_atr(high, low, close, window), index=close.index), DonchianChannel=of(lambda high, low, close, window=20, offset=0: ser(close, donchian_channel_hband=high.rolling(window).max(), donchian_channel_lband=low.rolling(window).min(), donchian_channel_mband=(high.rolling(window).max() + low.rolling(window).min()) / 2)))
    volume = _module('ta.volume', OnBalanceVolumeIndicator=of(lambda close, volume: ser(close, on_balance_volume=_obv(close, volume))), MFIIndicator=of(lambda high, low, close, volume, window=14: ser(close, money_flow_index=_mfi(high, low, close, volume, window))), VolumeWeightedAveragePrice=of(lambda high, low, close, volume, window=14: ser(close, volume_weighted_average_price=(((high + low + close) / 3 * volume).rolling(window).sum() / volume.rolling(window).sum()))))
    _module('ta', trend=trend, momentum=momentum, volatility=volatility, volume=volume, utils=types.SimpleNamespace(dropna=lambda df: df))


# --- The candles, wherever the code asks for them --------------------------------

def _frame(is_capital=True, has_date=False):
    df = _candles.copy()
    df.columns = [c.capitalize() if is_capital else c for c in df.columns]
    if has_date:
        df.insert(0, 'Date' if is_capital else 'date', df.index)
        df = df.reset_index(drop=True)
    else:
        df.index.name = 'Date' if is_capital else 'date'
    return df


class _Pass:
    """Stands for everything that only draws or prints"""
    def __init__(self, *_, **__):
        pass

    def __getattr__(self, name):
        if name.startswith('__') and name.endswith('__'):
            raise AttributeError(name)
        return _Pass()

    def __call__(self, *_, **__):
        return _Pass()

    def __getitem__(self, _):
        return _Pass()

    def __setitem__(self, *_):
        pass

    def __iter__(self):
        return iter((_Pass(), _Pass()))

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def __len__(self):
        return 2


def _plotting():
    plotted = []

    def keep(*args, label=None, color=None, c=None, **_):
        data = [a for a in args if isinstance(a, (pd.Series, np.ndarray, list, pd.Index))]
        if label is None or not data or len(data[-1]) != _count():
            return [_Pass()]
        style = next((a for a in args if isinstance(a, str)), '')
        plotted.append((str(label), data[-1], color or c or '', style))
        return [_Pass()]

    class Axis(_Pass):
        def plot(self, *args, **k):
            return keep(*args, **k)

        def axhline(self, y=0, **_):
            _level(y)
            return _Pass()

        def __getattr__(self, name):
            if name.startswith('__'):
                raise AttributeError(name)
            if name in ('twinx', 'add_subplot', 'gca', 'subplot'):
                return lambda *_, **__: Axis()
            return _Pass()

    def subplots(rows=1, cols=1, **_):
        # Filled one by one, because numpy would try to look inside each of them
        axes = np.empty(rows * cols, dtype=object)
        for k in range(rows * cols):
            axes[k] = Axis()
        axes = axes[0] if rows * cols == 1 else axes.reshape(rows, cols) if rows > 1 and cols > 1 else axes
        return Axis(), axes

    class Plot(types.ModuleType):
        def __getattr__(self, name):
            if name.startswith('__'):
                raise AttributeError(name)
            return _Pass()
    plt = Plot('matplotlib.pyplot')
    plt.plot, plt.subplots = keep, subplots
    plt.axhline = lambda y=0, **_: _level(y)
    for name in ('figure', 'gca', 'subplot'):
        setattr(plt, name, lambda *_, **__: Axis())
    for name in ('matplotlib', 'mplfinance', 'seaborn', 'plotly', 'plotly.graph_objects', 'plotly.graph_objs', 'plotly.express', 'plotly.subplots', 'plotly.offline', 'matplotlib.dates', 'matplotlib.ticker', 'matplotlib.patches', 'mplfinance.original_flavor', 'bokeh', 'bokeh.plotting', 'tqdm', 'requests', 'dotenv', 'colorama', 'tabulate', 'IPython', 'IPython.display', 'streamlit', 'quantstats', 'pyfolio'):
        sys.modules[name] = Plot(name)
        sys.modules[name].__path__ = []
    sys.modules['matplotlib.pyplot'] = plt
    sys.modules['matplotlib'].pyplot = plt
    sys.modules['tqdm'].tqdm = lambda x=None, **_: x
    # A chart of all columns draws nothing here
    pd.DataFrame.plot = pd.Series.plot = property(lambda self: lambda *_, **__: Axis())
    return plotted


def _level(y):
    try:
        y = float(y)
    except (TypeError, ValueError):
        return
    if not any(l['price'] == y for l in _made['levels']):
        _made['levels'].append({'price': y, 'title': '', 'color': ''})


def _sources(code):
    is_capital = not re.search(r"\[\s*['\"](?:close|high|low|open)['\"]\s*\]|\bdf\w*\.(?:close|high|low|open)\b", code)
    has_date = bool(re.search(r"\[\s*['\"]date['\"]\s*\]|index_col|set_index\(|parse_dates|\.date\b", code, re.I))

    def download(*_, **__):
        return _frame(True)

    class Ticker(_Pass):
        def history(self, *_, **__):
            return _frame(True)
    _module('yfinance', download=download, Ticker=Ticker, pdr_override=lambda: None)
    data = _module('pandas_datareader.data', DataReader=download, get_data_yahoo=download)
    _module('pandas_datareader', data=data, DataReader=download).__path__ = []

    class Exchange(_Pass):
        def fetch_ohlcv(self, *_, **__):
            stamps = ((_candles.index - pd.Timestamp('1970-01-01')) // pd.Timedelta('1ms')).tolist()
            return [[t, *row] for t, row in zip(stamps, _candles[['open', 'high', 'low', 'close', 'volume']].to_numpy().tolist())]
    sys.modules['ccxt'] = type('ccxt', (types.ModuleType,), {'__getattr__': lambda self, name: Exchange})('ccxt')

    def read(*_, index_col=None, **__):
        # Code that makes the dates the index itself needs them as a column
        return _frame(is_capital, has_date and index_col is None)
    for name in ('read_csv', 'read_excel', 'read_parquet', 'read_json', 'read_pickle', 'read_feather', 'read_sql', 'read_hdf'):
        setattr(pd, name, read)
    return is_capital


# --- Strategies ----------------------------------------------------------------------

class _Book:
    """Fills orders from the open of the next candle on. A stop counts before a target."""
    def __init__(self, cash=10000.0):
        self.cash, self.orders, self.open, self.at = cash, [], [], 0
        self.o, self.h, self.l, self.c = (_candles[k].to_numpy() for k in ('open', 'high', 'low', 'close'))
        self.trades = []

    @property
    def size(self):
        return sum(t['size'] * t['way'] for t in self.open)

    @property
    def equity(self):
        return self.cash + sum(t['way'] * (self.c[self.at] - t['entry']) * t['size'] for t in self.open)

    def _close(self, t, price, why, size=None):
        part = min(size or t['size'], t['size'])
        self.cash += t['way'] * (price - t['entry']) * part
        self.trades.append({'isLong': t['way'] > 0, 'entryAt': t['at'], 'entry': t['entry'], 'exitAt': self.at, 'exit': price, 'why': why, 'isAtOpen': why in ('signal', 'rule'), 'stop': t['first'][0], 'target': t['first'][1], 'size': part, 'entrySize': t['full']})
        t['size'] -= part
        t['result'] = t.get('result', 0) + t['way'] * (price - t['entry']) * part
        if t['size'] <= 1e-12 * t['full']:
            self.open.remove(t)
        return t

    def fill(self, order, price):
        left, way = order['size'], order['way']
        for t in [t for t in self.open if t['way'] != way and (order.get('of') is None or t is order['of'])] if order.get('nets', True) else []:
            if left <= 1e-12:
                break
            part = min(left, t['size'])
            self._close(t, price, 'signal' if order.get('opens', True) and left > t['size'] else 'rule', part)
            left -= part
        made = None
        if order.get('opens', True) and left > 1e-12 * order['size']:
            made = {'way': way, 'size': left, 'full': left, 'entry': price, 'at': self.at, 'sl': order.get('sl'), 'tp': order.get('tp'), 'first': (order.get('sl'), order.get('tp'))}
            self.open.append(made)
        if order.get('done'):
            order['done'](order, price, made)

    def begin(self, at):
        """What was ordered before this candle"""
        self.at = at
        o, h, l = self.o[at], self.h[at], self.l[at]
        for order in list(self.orders):
            if order not in self.orders:
                continue
            stop, limit, way = order.get('stop'), order.get('limit'), order['way']
            price = o
            if stop is not None:
                price = max(o, stop) if way > 0 else min(o, stop)
                if (h < price) if way > 0 else (l > price):
                    continue
            elif limit is not None:
                price = min(o, limit) if way > 0 else max(o, limit)
                if (l > price) if way > 0 else (h < price):
                    continue
            self.orders.remove(order)
            self.fill(order, price)
        for t in list(self.open):
            stop, target, way = t['sl'], t['tp'], t['way']
            is_new = t['at'] == at
            if stop is not None and (l <= stop if way > 0 else h >= stop):
                self._close(t, stop if is_new or (o > stop if way > 0 else o < stop) else o, 'stop')
            elif target is not None and (h >= target if way > 0 else l <= target):
                self._close(t, target if is_new or (o < target if way > 0 else o > target) else o, 'target')

    def asked(self, way):
        _mark('Buy' if way > 0 else 'Sell', 'buy' if way > 0 else 'sell', [self.at])

    def finish(self):
        for t in list(self.open):
            self._close(t, self.c[self.at], 'end')
        _made['trades'].extend(self.trades)
        _made['isStrategy'] = True


def _backtesting():
    class Values(np.ndarray):
        """What is known until now. The last one is [-1]."""
        @property
        def s(self):
            return pd.Series(np.asarray(self), index=_candles.index[:len(self)])

        @property
        def df(self):
            return self.s.to_frame()

        def __bool__(self):
            return bool(np.asarray(self).flat[-1])

        def __float__(self):
            return float(np.asarray(self).flat[-1])

    class Data:
        def __init__(self):
            self._at = _count()
            self._df = _frame(True)

        def __len__(self):
            return self._at

        def __getattr__(self, name):
            if name.startswith('_') or name.capitalize() not in self._df:
                raise AttributeError(name)
            return self._df[name.capitalize()].to_numpy()[:self._at].view(Values)

        def __getitem__(self, name):
            return getattr(self, name)

        @property
        def index(self):
            return self._df.index[:self._at]

        @property
        def df(self):
            return self._df.iloc[:self._at]

        @property
        def pip(self):
            return 0.01

    class Trade:
        def __init__(self, book, t):
            self._book, self._t = book, t

        size = property(lambda self: self._t['size'] * self._t['way'])
        is_long = property(lambda self: self._t['way'] > 0)
        is_short = property(lambda self: self._t['way'] < 0)
        entry_price = property(lambda self: self._t['entry'])
        entry_bar = property(lambda self: self._t['at'])
        entry_time = property(lambda self: _candles.index[self._t['at']])
        pl = property(lambda self: self._t['way'] * (self._book.c[self._book.at] - self._t['entry']) * self._t['size'])
        pl_pct = property(lambda self: self._t['way'] * (self._book.c[self._book.at] / self._t['entry'] - 1))
        value = property(lambda self: self._t['size'] * self._book.c[self._book.at])

        def _level(key):
            return property(lambda self: self._t[key], lambda self, v: self._t.__setitem__(key, v))
        sl, tp = _level('sl'), _level('tp')

        def close(self, portion=1.0):
            self._book.orders.append({'way': -self._t['way'], 'size': self._t['size'] * portion, 'opens': False, 'of': self._t})

    class Position:
        def __init__(self, book):
            self._book = book

        size = property(lambda self: self._book.size)
        is_long = property(lambda self: self._book.size > 0)
        is_short = property(lambda self: self._book.size < 0)
        pl = property(lambda self: sum(Trade(self._book, t).pl for t in self._book.open))

        @property
        def pl_pct(self):
            value = sum(t['entry'] * t['size'] for t in self._book.open)
            return 100 * self.pl / value if value else 0

        def __bool__(self):
            return bool(self._book.size != 0)

        def close(self, portion=1.0):
            for t in self._book.open:
                Trade(self._book, t).close(portion)

    class Strategy:
        def __init__(self, book, data, settings):
            self._book, self._lines = book, []
            self.data, self.position = data, Position(book)
            for k, v in settings.items():
                setattr(self, k, v)

        def I(self, func, *args, name=None, plot=True, overlay=None, color=None, scatter=False, **settings):
            out = func(*args, **settings)
            out = out.to_numpy().T if isinstance(out, pd.DataFrame) else np.asarray(out, dtype=float)
            title = name if isinstance(name, str) else f"{getattr(func, '__name__', 'line')}{tuple(a for a in args if isinstance(a, (int, float)))}".replace('<lambda>', 'Line').replace('()', '').replace(',)', ')')
            rows = []
            for k, row in enumerate(np.atleast_2d(out)):
                row = _floats(row, _count())
                if plot:
                    _line(title if out.ndim == 1 else f'{title} {k + 1}', row, color or '', overlay=overlay)
                rows.append(row)
            made = rows[0] if out.ndim == 1 else np.array(rows)
            self._lines.append(made)
            return made.view(Values)

        def _order(self, way, size=0.9999, limit=None, stop=None, sl=None, tp=None, tag=None):
            price = limit or stop or self._book.c[self._book.at]
            units = size if size >= 1 else max(self._book.equity, 1) * size / price
            if self._book.exclusive:
                self._book.orders.clear()
                self.position.close()
            self._book.asked(way)
            self._book.orders.append({'way': way, 'size': units, 'limit': limit, 'stop': stop, 'sl': sl, 'tp': tp, 'nets': not self._book.hedging})

        def buy(self, **k):
            self._order(1, **k)

        def sell(self, **k):
            self._order(-1, **k)

        trades = property(lambda self: tuple(Trade(self._book, t) for t in self._book.open))
        closed_trades = property(lambda self: tuple(types.SimpleNamespace(pl=(1 if t['isLong'] else -1) * (t['exit'] - t['entry']) * t['size'], is_long=t['isLong'], is_short=not t['isLong'], exit_bar=t['exitAt'], entry_bar=t['entryAt']) for t in self._book.trades))
        orders = property(lambda self: tuple(types.SimpleNamespace(cancel=lambda o=o: self._book.orders.remove(o), **{k: o.get(k) for k in ('size', 'limit', 'stop', 'sl', 'tp')}) for o in self._book.orders))
        equity = property(lambda self: self._book.equity)

        def init(self):
            pass

        def next(self):
            pass

    class Backtest:
        _count = 0

        def __init__(self, data=None, strategy=None, *, cash=10000, commission=0, exclusive_orders=False, hedging=False, trade_on_close=False, **_):
            self._strategy, self._cash, self._exclusive, self._hedging = strategy, cash, exclusive_orders, hedging
            if trade_on_close:
                _made['notes'].append('Orders are filled at the open of the next candle, and not at the close.')

        def run(self, **settings):
            if Backtest._count:
                return _Pass()
            Backtest._count += 1
            book = _Book(float(self._cash))
            book.exclusive, book.hedging = self._exclusive, self._hedging
            data = Data()
            one = self._strategy(book, data, settings)
            one.init()
            lines = {k: np.asarray(v) for k, v in vars(one).items() if isinstance(v, Values) or (isinstance(v, np.ndarray) and v.shape[-1:] == (_count(),))}
            groups = {k: [np.asarray(x) for x in v] for k, v in vars(one).items() if isinstance(v, (list, tuple)) and v and all(isinstance(x, Values) for x in v)}
            first = max([0] + [int(_valid(r)) for v in [*lines.values(), *(x for g in groups.values() for x in g)] for r in np.atleast_2d(v) if np.isfinite(r).any()]) + 1
            for at in range(1, _count()):
                book.begin(at)
                if at < first:
                    continue
                data._at = at + 1
                for k, v in lines.items():
                    setattr(one, k, v[..., :at + 1].view(Values))
                for k, v in groups.items():
                    setattr(one, k, [x[..., :at + 1].view(Values) for x in v])
                one.next()
            book.finish()
            _made['title'] = _made['title'] or self._strategy.__name__
            return _Pass()

        def optimize(self, **_):
            _made['notes'].append('The search for the best settings (optimize) is left out. The code runs with the settings that it starts with.')
            return self.run()

        def plot(self, **_):
            return _Pass()

    def crossover(a, b):
        get = lambda x: (x[-2], x[-1]) if hasattr(x, '__len__') else (x, x)
        (p, q), (r, s) = get(a), get(b)
        return bool(p < r and q > s)
    lib = _module('backtesting.lib', crossover=crossover, cross=lambda a, b: crossover(a, b) or crossover(b, a), resample_apply=lambda *_, **__: _refuse('resample_apply can’t be run yet.'), SignalStrategy=Strategy, TrailingStrategy=Strategy, barssince=lambda c, default=np.inf: next((i for i, v in enumerate(reversed(np.asarray(c))) if v), default))
    test = _module('backtesting.test', GOOG=_frame(True), EURUSD=_frame(True), BTCUSD=_frame(True), SMA=lambda x, n: pd.Series(np.asarray(x)).rolling(n).mean().to_numpy())
    made = _module('backtesting', Backtest=Backtest, Strategy=Strategy, lib=lib, test=test, set_bokeh_output=lambda *_, **__: None)
    made.__path__ = []
    return Strategy, Backtest


class Unsupported(Exception):
    pass


def _refuse(text):
    raise Unsupported(text)


def _backtrader():
    class Line:
        """A line that is read from now back: [0] is now and [-1] is one candle ago"""
        def __init__(self, values, clock):
            self._v, self._clock = np.asarray(values, dtype=float), clock

        def __getitem__(self, k):
            at = self._clock.at + k
            if k > 0:
                _refuse('This looks at a later candle, with a number above 0 between [ ]. That can’t be known while trading.')
            return self._v[at] if at >= 0 else np.nan

        def get(self, ago=0, size=1):
            at = self._clock.at + ago + 1
            return list(self._v[max(0, at - size):at])

        def __call__(self, ago=0):
            return Line(pd.Series(self._v).shift(-ago).to_numpy(), self._clock)

        def __len__(self):
            return self._clock.at + 1

        def date(self, ago=0):
            return _candles.index[self._clock.at + ago].date()

        def time(self, ago=0):
            return _candles.index[self._clock.at + ago].time()

        def datetime(self, ago=0):
            return _candles.index[self._clock.at + ago].to_pydatetime()

        def __bool__(self):
            return bool(self[0])

        def __float__(self):
            return float(self[0])

        def _do(self, other, f):
            return Line(f(self._v, other._v if isinstance(other, Line) else getattr(other, 'line', types.SimpleNamespace(_v=other))._v if hasattr(other, 'line') else other), self._clock)
    for name in ('add', 'sub', 'mul', 'truediv', 'gt', 'lt', 'ge', 'le', 'radd', 'rsub', 'rmul', 'rtruediv'):
        import operator
        base = name[1:] if name.startswith('r') else name
        op = getattr(operator, base)
        setattr(Line, f'__{name}__', (lambda op: lambda self, other: self._do(other, op))(op) if base == name else (lambda op: lambda self, other: self._do(other, lambda a, b: op(b, a)))(op))

    clock = types.SimpleNamespace(at=_count() - 1)
    lines_made = []

    def group(title, main, **lines):
        made = types.SimpleNamespace()
        out = {k: Line(v, clock) for k, v in lines.items()}
        first = Line(next(iter(lines.values())) if main is None else lines[main], clock)

        class Group(Line):
            pass
        g = Group(first._v, clock)
        g.line = first
        g.lines = types.SimpleNamespace(**out)
        g.l = g.lines
        for k, v in out.items():
            setattr(g, k, v)
        for k, v in lines.items():
            lines_made.append((title if len(lines) == 1 else f'{title} {k}', v))
        del made
        return g

    def source(args, data):
        return next((a for a in args if isinstance(a, (Line, Data))), data.close)

    def val(x):
        return (x.close if isinstance(x, Data) else x)._v

    class Data:
        def __init__(self):
            for k in ('open', 'high', 'low', 'close', 'volume'):
                setattr(self, k, Line(_candles[k].to_numpy(), clock))
            self.openinterest = Line(np.zeros(_count()), clock)
            self.datetime = self.close
            self.lines = self.l = self
            self._name = 'chart'

        def __len__(self):
            return clock.at + 1

        def __getitem__(self, k):
            return self.close[k]

        def __call__(self, ago=0):
            return self.close(ago)
    data = Data()
    hlc = [data.high._v, data.low._v, data.close._v]

    def simple(title, f, first):
        def make(*args, **k):
            k.pop('plot', None); k.pop('subplot', None); k.pop('plotname', None); k.pop('safediv', None); k.pop('movav', None)
            numbers = [a for a in args if isinstance(a, (int, float))]
            n = k.get('period', numbers[0] if numbers else first)
            return group(f'{title} {n}', None, line=f(val(source(args, data)), int(n)))
        return make

    def macd(*args, period_me1=12, period_me2=26, period_signal=9, **_):
        x = val(source(args, data)); m = _ema(x, period_me1) - _ema(x, period_me2); s = _ema(m, period_signal)
        return group('MACD', 'macd', macd=m, signal=s, histo=m - s)

    def bands(*args, period=20, devfactor=2.0, **_):
        x = val(source(args, data)); m = _sma(x, period); d = pd.Series(x).rolling(period).std(ddof=0).to_numpy()
        return group('Bollinger', 'mid', mid=m, top=m + devfactor * d, bot=m - devfactor * d)

    def cross(a, b, way=0):
        x = val(a); y = val(b) if isinstance(b, (Line, Data)) else np.full(len(x), float(b))
        d = np.sign(x - y)
        was = pd.Series(d).shift()
        out = np.where((d > 0) & (was <= 0), 1, np.where((d < 0) & (was >= 0), -1, 0))
        if way:
            out = (out == way).astype(int)
        return Line(out, clock)
    wilder = lambda x, n: _ema(x, n, 1 / n)
    I = dict(SimpleMovingAverage=simple('SMA', _sma, 30), ExponentialMovingAverage=simple('EMA', _ema, 30), WeightedMovingAverage=simple('WMA', _wma, 30), HullMovingAverage=simple('HMA', _hma, 30), SmoothedMovingAverage=simple('SMMA', wilder, 30), KAMA=simple('KAMA', _kama, 30), DoubleExponentialMovingAverage=simple('DEMA', lambda x, n: 2 * _ema(x, n) - _ema(_ema(x, n), n), 30), RSI=simple('RSI', _rsi, 14), ATR=simple('ATR', lambda _, n: _atr(*hlc, n), 14), AverageDirectionalMovementIndex=simple('ADX', lambda _, n: _adx(*hlc, n)[0], 14), CommodityChannelIndex=simple('CCI', lambda _, n: _cci(*hlc, n), 20), Momentum=simple('Momentum', lambda x, n: pd.Series(x).diff(n).to_numpy(), 12), RateOfChange=simple('ROC', lambda x, n: pd.Series(x).pct_change(n).to_numpy(), 12), Highest=simple('Highest', lambda x, n: _roll(x, n, 'max'), 30), Lowest=simple('Lowest', lambda x, n: _roll(x, n, 'min'), 30), StandardDeviation=simple('StdDev', lambda x, n: pd.Series(x).rolling(n).std(ddof=0).to_numpy(), 20), WilliamsR=simple('WilliamsR', lambda _, n: -100 * (_roll(hlc[0], n, 'max') - hlc[2]) / (_roll(hlc[0], n, 'max') - _roll(hlc[1], n, 'min')), 14), SumN=simple('Sum', lambda x, n: _roll(x, n, 'sum'), 1),
             MACD=macd, BollingerBands=bands, CrossOver=cross, CrossUp=lambda a, b, **_: cross(a, b, 1), CrossDown=lambda a, b, **_: cross(a, b, -1), ParabolicSAR=lambda *_, af=0.02, afmax=0.2, **__: group('SAR', None, psar=_sar(hlc[0], hlc[1], af, afmax)), Stochastic=lambda *_, period=14, period_dfast=3, period_dslow=3, **__: (lambda s: group('Stochastic', 'percK', percK=s[0], percD=s[1]))(_stoch(*hlc, period, period_dfast, period_dslow)), DirectionalMovementIndex=lambda *_, period=14, **__: (lambda s: group('ADX', 'adx', adx=s[0], plusDI=s[1], minusDI=s[2]))(_adx(*hlc, period)))
    for short, long in dict(SMA='SimpleMovingAverage', MovingAverageSimple='SimpleMovingAverage', EMA='ExponentialMovingAverage', MovingAverageExponential='ExponentialMovingAverage', WMA='WeightedMovingAverage', HMA='HullMovingAverage', SMMA='SmoothedMovingAverage', DEMA='DoubleExponentialMovingAverage', RelativeStrengthIndex='RSI', RSI_Safe='RSI', RSI_SMA='RSI', AverageTrueRange='ATR', ADX='AverageDirectionalMovementIndex', CCI='CommodityChannelIndex', ROC='RateOfChange', MACDHisto='MACD', BBands='BollingerBands', PSAR='ParabolicSAR', StochasticSlow='Stochastic', DMI='DirectionalMovementIndex', StdDev='StandardDeviation', MaxN='Highest', MinN='Lowest', DirectionalMovement='DirectionalMovementIndex').items():
        I[short] = I[long]
    indicators = _module('backtrader.indicators', **I)
    talib = sys.modules['talib']
    bt_talib = types.SimpleNamespace(**{name: (lambda f: lambda *args, **k: Line(f(*[a._v if isinstance(a, Line) else a for a in args], **k), clock))(getattr(talib, name)) for name in vars(talib) if name.isupper()})

    class Params:
        def __init__(self, cls, given):
            for base in reversed(cls.__mro__):
                own = base.__dict__.get('params', ())
                for k, v in (own.items() if isinstance(own, dict) else own if isinstance(own, (tuple, list)) else ()):
                    setattr(self, k, v)
            self.__dict__.update(given)

    class Order:
        Created, Submitted, Accepted, Partial, Completed, Canceled, Expired, Margin, Rejected = range(9)
        Market, Close, Limit, Stop, StopLimit, StopTrail = range(6)

        def __init__(self, way, raw):
            self._way, self._raw, self.status = way, raw, self.Accepted
            self.executed = types.SimpleNamespace(price=0.0, value=0.0, comm=0.0, size=0.0)
            self.created = types.SimpleNamespace(price=0.0, size=0.0)
            self.ref = id(self)
            self.alive = lambda: self.status < self.Completed

        isbuy = lambda self: self._way > 0
        issell = lambda self: self._way < 0
        getstatusname = lambda self, *_: 'Completed'

    class Strategy:
        params = ()

        def __new__(cls, *_, **__):
            self = object.__new__(cls)
            return self

        def _setup(self, book, given):
            self._book, self._name = book, type(self).__name__
            self.params = self.p = Params(type(self), given)
            self.data = self.data0 = data
            self.datas = [data]
            self.lines = self.l = data
            self.datetime = data.close
            self.broker = types.SimpleNamespace(getvalue=lambda *_: book.equity, get_value=lambda *_: book.equity, getcash=lambda: book.equity, get_cash=lambda: book.equity, cash=book.cash, setcash=lambda *_: None)
            self.env = self.cerebro = _Pass()
            self._news, self.stats = [], _Pass()

        @property
        def position(self):
            book = self._book

            class Position:
                size = book.size
                price = book.open[0]['entry'] if book.open else 0.0
                __bool__ = lambda s: bool(s.size != 0)
            return Position()

        getposition = lambda self, *_, **__: self.position

        def __len__(self):
            return clock.at + 1

        def _order(self, way, size=None, price=None, exectype=None, opens=True, trailamount=None, trailpercent=None, parent=None, transmit=True, oco=None, **_):
            if exectype == Order.StopTrail:
                _refuse('A StopTrail order can’t be run yet. Close the trade in next( ) instead.')
            raw = {'way': way, 'size': size or self._sizer(way), 'opens': opens, 'stop': price if exectype in (Order.Stop, Order.StopLimit) else None, 'limit': price if exectype == Order.Limit else None}
            order = Order(way, raw)
            order._oco = oco

            def done(_, at, made):
                order.status = Order.Completed
                order.executed.price, order.executed.size, order.executed.value = at, way * raw['size'], at * raw['size']
                self._news.append(order)
                for other in [o for o in self._sent if o._oco is order or order._oco is o]:
                    self.cancel(other)
            raw['done'] = done
            # What ends an open trade is no entry
            if not (self._book.size * way < 0 and raw['size'] <= abs(self._book.size) + 1e-9) and raw['stop'] is None and raw['limit'] is None:
                self._book.asked(way)
            self._book.orders.append(raw)
            self._sent.append(order)
            return order
        _sent = []
        _stake = None

        def _sizer(self, way):
            held = self._book.size
            return self._stake(self._book) if self._stake else 1

        def buy(self, data=None, **k):
            return self._order(1, **k)

        def sell(self, data=None, **k):
            return self._order(-1, **k)

        def close(self, data=None, size=None, **k):
            held = self._book.size
            return self._order(-1 if held > 0 else 1, size=size or abs(held), opens=False, **k) if held else None

        def buy_bracket(self, *_, price=None, stopprice=None, limitprice=None, size=None, exectype=Order.Market, **__):
            return self._bracket(1, price, stopprice, limitprice, size, exectype)

        def sell_bracket(self, *_, price=None, stopprice=None, limitprice=None, size=None, exectype=Order.Market, **__):
            return self._bracket(-1, price, stopprice, limitprice, size, exectype)

        def _bracket(self, way, price, stop, limit, size, kind):
            main = self._order(way, size=size, price=price, exectype=kind)
            main._raw['sl'], main._raw['tp'] = stop, limit
            return [main, main, main]

        def order_target_size(self, data=None, target=0, **k):
            d = target - self._book.size
            return self._order(1 if d > 0 else -1, size=abs(d), **k) if d else None

        def order_target_percent(self, data=None, target=0.0, **k):
            return self.order_target_size(target=self._book.equity * target / self._book.c[self._book.at], **k)

        def order_target_value(self, data=None, target=0.0, **k):
            return self.order_target_size(target=target / self._book.c[self._book.at], **k)

        def cancel(self, order):
            if order is not None and order._raw in self._book.orders:
                self._book.orders.remove(order._raw)
                order.status = Order.Canceled

        def log(self, *_, **__):
            pass

        for _name in ('start', 'stop', 'prenext', 'next', 'notify_order', 'notify_trade', 'notify_cashvalue', 'nextstart', 'addminperiod', 'setsizer', 'add_timer'):
            locals()[_name] = lambda self, *_, **__: None

    def run(cls, given, stake=None, cash=10000.0):
        book = _Book(cash)
        one = cls.__new__(cls)
        one._sent, one._stake = [], stake
        one._setup(book, given)
        # Indicators of his own read self.data while they are made
        clock.at = _count() - 1
        before = len(lines_made)
        one.__init__()
        mine = lines_made[before:]
        # Strategies wait until each indicator has a value
        first = max([0] + [_valid(v) for _, v in mine if np.isfinite(v).any()])
        one.start()
        for at in range(_count()):
            clock.at = at
            book.begin(at) if at else None
            news, one._news = one._news, []
            for order in news:
                one.notify_order(order)
            for t in book.trades[getattr(one, '_told', 0):]:
                pnl = (1 if t['isLong'] else -1) * (t['exit'] - t['entry']) * t['size']
                one.notify_trade(types.SimpleNamespace(isclosed=True, isopen=False, pnl=pnl, pnlcomm=pnl, justopened=False, size=0, price=t['entry'], value=0, ref=at, barlen=t['exitAt'] - t['entryAt']))
            one._told = len(book.trades)
            one.next() if at >= first else one.prenext()
        one.stop()
        book.finish()
        _made['title'] = _made['title'] or cls.__name__
        for title, v in mine:
            _line(title, v)
        return one

    class Cerebro:
        def __init__(self, *_, **__):
            self._all, self._stake, self._cash = [], None, 10000.0
            self.broker = types.SimpleNamespace(setcash=self._set, set_cash=self._set, setcommission=lambda *_, **__: None, getvalue=lambda: self._cash, get_value=lambda: self._cash, getcash=lambda: self._cash, set_slippage_perc=lambda *_, **__: None, set_coc=lambda *_: None, set_checksubmit=lambda *_: None)

        def _set(self, cash):
            self._cash = float(cash)

        def addstrategy(self, cls, *_, **given):
            self._all.append((cls, given))

        def optstrategy(self, cls, **given):
            _made['notes'].append('The search for the best settings (optstrategy) is left out. The first of them are used.')
            self._all.append((cls, {k: next(iter(v)) if hasattr(v, '__iter__') else v for k, v in given.items()}))

        def addsizer(self, sizer, **k):
            stake, share = k.get('stake', 1), k.get('percents', 20)
            self._stake = (lambda book: book.equity * share / 100 / book.c[book.at]) if 'ercent' in str(sizer) or 'AllIn' in str(sizer) else lambda _: stake

        def run(self, *_, **__):
            return [run(cls, given, self._stake, self._cash) for cls, given in self._all[:1]]

        def __getattr__(self, name):
            if name.startswith('_'):
                raise AttributeError(name)
            return lambda *_, **__: _Pass()
    made = _module('backtrader', Strategy=Strategy, SignalStrategy=Strategy, Cerebro=Cerebro, Order=Order, indicators=indicators, ind=indicators, talib=bt_talib, feeds=_Pass(), analyzers=_Pass(), observers=_Pass(), sizers=types.SimpleNamespace(FixedSize='FixedSize', SizerFix='FixedSize', PercentSizer='PercentSizer', AllInSizer='AllInSizer', PercentSizerInt='PercentSizer'), TimeFrame=_Pass(), num2date=lambda *_: _candles.index[clock.at], Indicator=_Later, date2num=lambda x: x)
    made.And = lambda *a: Line(np.logical_and.reduce([x._v.astype(bool) for x in a]), clock)
    made.Or = lambda *a: Line(np.logical_or.reduce([x._v.astype(bool) for x in a]), clock)
    made.Max = lambda *a: Line(np.maximum.reduce([x._v if isinstance(x, Line) else np.full(_count(), x) for x in a]), clock)
    made.Min = lambda *a: Line(np.minimum.reduce([x._v if isinstance(x, Line) else np.full(_count(), x) for x in a]), clock)
    made.If = lambda c, a, b: Line(np.where(c._v.astype(bool), a._v if isinstance(a, Line) else a, b._v if isinstance(b, Line) else b), clock)
    made.__path__ = []
    return Strategy, run


class _Later:
    """Indicators that the code makes itself as a class of backtrader"""
    def __init_subclass__(cls, **_):
        _refuse('An indicator of your own as a class of backtrader (bt.Indicator) can’t be run yet. Work it out in the strategy instead.')


def _freqtrade():
    class Parameter:
        def __init__(self, *args, default=None, **_):
            self.value = default if default is not None else (args[0][0] if args and isinstance(args[0], (list, tuple)) else args[0] if args else True)

    class IStrategy:
        timeframe, stoploss, minimal_roi, can_short, startup_candle_count = '1h', -0.99, {}, False, 0

        def __init__(self, config=None):
            self.config, self.dp, self.wallets = config or {}, None, None

        def populate_indicators(self, df, metadata):
            return df

        def populate_entry_trend(self, df, metadata):
            return df

        def populate_exit_trend(self, df, metadata):
            return df
    _module('freqtrade.strategy', IStrategy=IStrategy, IntParameter=Parameter, DecimalParameter=Parameter, CategoricalParameter=Parameter, BooleanParameter=Parameter, RealParameter=Parameter, merge_informative_pair=lambda *_, **__: _refuse('Candles of another market or timeframe can’t be used yet.'), informative=lambda *_, **__: _refuse('Candles of another market or timeframe can’t be used yet.'), stoploss_from_open=lambda a, b, **_: a, timeframe_to_minutes=lambda *_: 60)
    _module('freqtrade.strategy.interface', IStrategy=IStrategy)
    _module('freqtrade', strategy=sys.modules['freqtrade.strategy']).__path__ = []
    sys.modules['freqtrade.strategy'].__path__ = []
    _module('freqtrade.persistence', Trade=_Pass())

    def above(a, b):
        b = b if isinstance(b, pd.Series) else pd.Series(b, index=a.index)
        return (a > b) & (a.shift() <= b.shift())

    def below(a, b):
        b = b if isinstance(b, pd.Series) else pd.Series(b, index=a.index)
        return (a < b) & (a.shift() >= b.shift())

    def qbands(x, window=20, stds=2):
        m, d = x.rolling(window).mean(), x.rolling(window).std(ddof=1)
        return pd.DataFrame({'upper': m + stds * d, 'mid': m, 'lower': m - stds * d})

    def heikin(df):
        close = (df['open'] + df['high'] + df['low'] + df['close']) / 4
        o = [(df['open'].iloc[0] + df['close'].iloc[0]) / 2]
        for c in close.iloc[:-1]:
            o.append((o[-1] + c) / 2)
        o = pd.Series(o, index=df.index)
        return pd.DataFrame({'open': o, 'close': close, 'high': np.fmax(df['high'], np.fmax(o, close)), 'low': np.fmin(df['low'], np.fmin(o, close))})
    q = _module('technical.qtpylib', crossed_above=above, crossed_below=below, crossed=lambda a, b: above(a, b) | below(a, b), bollinger_bands=qbands, typical_price=lambda d: (d['high'] + d['low'] + d['close']) / 3, heikinashi=heikin)
    _module('technical', qtpylib=q).__path__ = []
    _module('technical.indicators', hull_moving_average=lambda d, n, field='close': pd.Series(_hma(d[field], n), index=d.index))
    vendor = _module('freqtrade.vendor', qtpylib=types.SimpleNamespace(indicators=q)); vendor.__path__ = []
    inner = _module('freqtrade.vendor.qtpylib', indicators=q); inner.__path__ = []
    sys.modules['freqtrade.vendor.qtpylib.indicators'] = q

    def run(cls):
        one = cls({})
        meta = {'pair': 'CHART'}
        df = _frame(False, True)
        df = one.populate_indicators(df, meta)
        _from_frame(df, None, False)
        old = hasattr(one, 'populate_buy_trend')
        df = one.populate_buy_trend(df, meta) if old else one.populate_entry_trend(df, meta)
        df = one.populate_sell_trend(df, meta) if old else one.populate_exit_trend(df, meta)
        get = lambda *names: next((df[n].fillna(0).to_numpy() == 1 for n in names if n in df), np.zeros(_count(), bool))
        el, xl, es, xs = get('enter_long', 'buy'), get('exit_long', 'sell'), get('enter_short'), get('exit_short')
        if not one.can_short:
            es[:] = False
        book = _Book()
        roi = sorted(((int(k), float(v)) for k, v in dict(one.minimal_roi or {}).items()), reverse=True)
        minutes = (_candles.index[1] - _candles.index[0]).total_seconds() / 60 if _count() > 1 else 60
        for at in range(_count()):
            if at:
                for t in book.open:
                    # What is taken as profit gets less with time
                    gain = next((v for m, v in roi if (at - t['at']) * minutes >= m), None)
                    t['tp'] = t['entry'] * (1 + t['way'] * gain) if gain is not None else None
                for o in book.orders:
                    o['sl'] = book.o[at] * (1 + o['way'] * max(-0.99, float(one.stoploss)))
                book.begin(at)
            book.at = at
            held = book.open[0] if book.open else None
            if held and (xl if held['way'] > 0 else xs)[at] and not (el if held['way'] > 0 else es)[at]:
                book.orders.append({'way': -held['way'], 'size': held['size'], 'opens': False})
            elif not held and el[at] != es[at]:
                way = 1 if el[at] else -1
                book.asked(way)
                book.orders.append({'way': way, 'size': 1.0})
        for t in book.trades:
            t['target'] = None
        book.finish()
        for name in ('trailing_stop', 'use_custom_stoploss'):
            if getattr(one, name, False):
                _made['notes'].append('The trailing stop of freqtrade is left out.')
        _made['title'] = cls.__name__
    return IStrategy, run


# --- What comes out of a script ------------------------------------------------------

_PRICES = {'open', 'high', 'low', 'close', 'volume', 'adj close', 'date', 'time', 'timestamp', 'datetime', 'index', 'dividends', 'stock splits', 'open_time', 'openinterest', 'symbol'}


def _from_frame(df, plotted, has_events=True):
    n = _count()
    for column in df.columns:
        title = column if isinstance(column, str) else ' '.join(map(str, column)) if isinstance(column, tuple) else str(column)
        if title.lower().strip() in _PRICES:
            continue
        _from_values(title, df[column], n, plotted, has_events)


def _from_values(title, series, n, plotted=None, has_events=True):
    if isinstance(series, pd.DataFrame) or len(series) > n:
        return
    values = pd.Series(np.asarray(series))
    offset = n - len(values)
    side = _side(title)
    if values.dtype == object or str(values.dtype) in ('str', 'string', 'category'):
        words = values.map(lambda v: _side(v) if isinstance(v, str) else None)
        if has_events and words.notna().any():
            # A word that stays the same is one signal
            fresh = words.notna() & (words != words.shift())
            for kind in ('buy', 'sell', 'close-buy', 'close-sell'):
                at = np.flatnonzero((fresh & (words == kind)).to_numpy()) + offset
                if len(at):
                    _mark({'buy': 'Buy', 'sell': 'Sell', 'close-buy': 'Close buy', 'close-sell': 'Close sell'}[kind], kind, at)
        if words.notna().any() or values.map(lambda v: isinstance(v, str)).any():
            return
    if str(values.dtype).startswith('datetime'):
        return
    numbers = _floats(values, len(values))
    if numbers is None:
        return
    known = numbers[np.isfinite(numbers)]
    if values.dtype == bool or (len(known) and set(np.unique(known)) <= {0.0, 1.0} and (side or re.search(r'signal|cross|entry|exit|buy|sell', title, re.I))):
        if has_events and len(known) and known.any():
            on = np.nan_to_num(numbers) == 1
            held = re.search(r'signal|position', title, re.I) and not side
            if held:
                was = np.concatenate([[False], on[:-1]])
                _mark('Buy', 'buy', np.flatnonzero(on & ~was) + offset)
                _mark('Close buy', 'close-buy', np.flatnonzero(~on & was) + offset)
            elif on.mean() > 0.2 and not side:
                # True for a long time at once: what counts is when that changes
                was = np.concatenate([[on[0]], on[:-1]])
                is_way = re.search(r'trend|direction|bull|up', title, re.I)
                _mark('Buy' if is_way else f'{title} starts', 'buy' if is_way else None, np.flatnonzero(on & ~was) + offset)
                _mark('Sell' if is_way else f'{title} ends', 'sell' if is_way else None, np.flatnonzero(~on & was) + offset)
            else:
                _mark(title, side, np.flatnonzero(on) + offset)
        return
    if len(known) and set(np.unique(known)) <= {-1.0, 0.0, 1.0} and re.search(r'signal|position|side|action|trade|direction|trend', title, re.I):
        if has_events:
            v = np.nan_to_num(numbers)
            was = np.concatenate([[0], v[:-1]])
            _mark('Buy', 'buy', np.flatnonzero((v == 1) & (was != 1)) + offset)
            _mark('Sell', 'sell', np.flatnonzero((v == -1) & (was != -1)) + offset)
            # The difference of a signal is 1 or -1 on single candles, and 0 in between says nothing
            is_single = not ((v != 0) & (v == was)).any()
            if re.search(r'position', title, re.I) and not is_single:
                _mark('Close buy', 'close-buy', np.flatnonzero((v == 0) & (was == 1)) + offset)
                _mark('Close sell', 'close-sell', np.flatnonzero((v == 0) & (was == -1)) + offset)
        return
    # df['Buy'] can hold the price on the candles of a signal, and nothing on the others
    if side and len(known) and len(known) < 0.5 * n:
        if has_events:
            _mark(title, side, np.flatnonzero(np.isfinite(numbers)) + offset)
        return
    if len(known) < 2:
        return
    _line(title, numbers)


def _from_result(out, title='Line'):
    if isinstance(out, pd.DataFrame):
        _from_frame(out, None)
    elif isinstance(out, pd.Series):
        _from_values(str(out.name or title), out, _count())
    elif isinstance(out, np.ndarray) and out.ndim == 1:
        _from_values(title, out, _count())
    elif isinstance(out, dict):
        for k, v in out.items():
            _from_result(v, str(k))
    elif isinstance(out, (tuple, list)):
        if len(out) == _count() and not any(isinstance(x, (pd.Series, pd.DataFrame, np.ndarray)) for x in out[:3]):
            _from_values(title, pd.Series(out), _count())
        else:
            for k, v in enumerate(out):
                if isinstance(v, (pd.DataFrame, pd.Series, np.ndarray, list)):
                    _from_result(v, f'{title} {k + 1}')


def _call(f, is_capital):
    """Gives a function the candles that it asks for by name"""
    given = {}
    for name, p in inspect.signature(f).parameters.items():
        if p.kind in (p.VAR_KEYWORD, p.VAR_POSITIONAL):
            continue
        low = name.lower().strip('_')
        kind = next((k for k in ('open', 'high', 'low', 'close', 'volume') if low in (k, k + 's', k + '_prices', k + '_price', k[0] if k != 'open' else 'open_')), None)
        if kind:
            given[name] = _candles[kind].copy()
        elif p.default is not p.empty:
            continue
        elif low in ('df', 'data', 'dataframe', 'ohlc', 'ohlcv', 'candles', 'bars', 'prices_df', 'd', 'stock_data', 'history', 'market_data', 'stock', 'quotes', 'klines'):
            given[name] = _frame(is_capital)
        elif low in ('src', 'source', 'series', 'price', 'prices', 'values', 'x', 's', 'arr'):
            given[name] = _candles['close'].copy()
        else:
            _refuse(f'The function {f.__name__} needs “{name}”, and I can’t tell what that is. Give it a value to start with, such as {name}=14.')
    return f(**given)


def run_user(data, code):
    global _candles
    data = json.loads(data)
    _fresh()
    index = pd.to_datetime(np.array(data['time'], dtype='int64'), unit='s')
    _candles = pd.DataFrame({k: np.array(data[k], dtype=float) for k in ('open', 'high', 'low', 'close', 'volume')}, index=index)
    for name in [m for m in sys.modules if m.split('.')[0] in ('backtesting', 'backtrader', 'freqtrade')]:
        del sys.modules[name]
    _talib(); _pandas_ta(); _ta()
    plotted = _plotting()
    is_capital = _sources(code)
    bt_strategy, backtest = _backtesting()
    br_strategy, run_backtrader = _backtrader()
    i_strategy, run_freqtrade = _freqtrade()

    def plot(values, title=None, color='', style='', overlay=None, label=None):
        _line(title or label or f"Line {len(_made['lines']) + 1}", values, color, style, overlay)

    def signal(name, where, title=None):
        _mark(title or str(name).capitalize(), _side(name), np.flatnonzero(np.nan_to_num(np.asarray(where, dtype=float)) == 1))
    space = {'__name__': '__main__', '__builtins__': builtins, 'np': np, 'pd': pd, 'df': _frame(is_capital), 'plot': plot, 'signal': signal, 'ta': sys.modules['pandas_ta'], 'talib': sys.modules['talib'],
             'buy': lambda where, title=None: signal('buy', where, title), 'sell': lambda where, title=None: signal('sell', where, title), 'hline': lambda y, *_, **__: _level(y), **{k: _candles[k].copy() for k in ('open', 'high', 'low', 'close', 'volume')}}
    del space['open']
    space['open_'] = _candles['open'].copy()
    before = {k: id(v) for k, v in space.items()}
    first = space['df']
    real = sys.stdout
    sys.stdout = io.StringIO()
    try:
        # Lines for a notebook are not Python
        text = re.sub(r'^\s*[!%].*$', '', code, flags=re.M)
        exec(compile(text, '<code>', 'exec'), space)
        own = {k: v for k, v in space.items() if not k.startswith('__') and before.get(k) != id(v)}
        classes = [v for v in own.values() if isinstance(v, type) and v.__module__ in ('__main__', 'builtins')]
        if not _made['trades'] and not _made['isStrategy']:
            last = lambda base: next((c for c in reversed(classes) if issubclass(c, base) and c is not base), None)
            if last(i_strategy):
                run_freqtrade(last(i_strategy)); _made['isStrategy'] = True
            elif last(bt_strategy):
                backtest(None, last(bt_strategy), exclusive_orders=True).run()
            elif last(br_strategy):
                run_backtrader(last(br_strategy), {})
        if not _made['isStrategy']:
            for title, values, color, style in plotted:
                if title.lower() not in _PRICES and not re.fullmatch(r'(?:close|closing|adj\w*|stock|btc)[ _]*prices?', title, re.I):
                    if any(m in style for m in '^v') or _side(title):
                        known = _floats(values, _count())
                        if known is not None and np.isfinite(known).sum() < 0.5 * _count():
                            _mark(title, _side(title) or ('buy' if '^' in style else 'sell' if 'v' in style else None), np.flatnonzero(np.isfinite(known)))
                            continue
                    _line(title, values, color if isinstance(color, str) else '')
            has_plots = len(_made['lines']) > 0
            frames = [v for k, v in own.items() if isinstance(v, pd.DataFrame) and len(v) <= _count()] + ([first] if len(first.columns) > 5 else [])
            for df in sorted(frames, key=lambda d: -len(d))[:3]:
                if len(df) > 0.3 * _count():
                    (lambda keep: (_from_frame(df, None), keep is None or _made.__setitem__('lines', keep)))(list(_made['lines']) if has_plots else None)
            if not _made['lines'] and not _made['events']:
                for k, v in own.items():
                    if isinstance(v, (pd.Series, np.ndarray)) and getattr(v, 'ndim', 1) == 1 and 0.3 * _count() < len(v) <= _count() and k.lower() not in _PRICES:
                        _from_values(k, v, _count())
            if not _made['lines'] and not _made['events']:
                functions = [v for v in own.values() if isinstance(v, types.FunctionType) and v.__code__.co_filename == '<code>']
                pick = next((f for w in ('strategy', 'signal', 'indicator', 'calculate', 'main', 'compute', 'run') for f in reversed(functions) if w in f.__name__.lower()), functions[-1] if functions else None)
                if pick:
                    out = _call(pick, is_capital)
                    _made['title'] = pick.__name__.replace('_', ' ')
                    _from_result(out, pick.__name__.replace('calculate_', '').replace('_', ' '))
    except Unsupported as e:
        return json.dumps({'error': str(e), 'kind': 'unsupported', 'line': _where(e)})
    except ModuleNotFoundError as e:
        return json.dumps({'error': f'The library “{e.name}” is not available here. numpy, pandas, talib, pandas_ta, ta, backtesting, backtrader and freqtrade are.', 'kind': 'unsupported', 'line': _where(e)})
    except SyntaxError as e:
        return json.dumps({'error': f'{e.msg}.', 'kind': 'wrong', 'line': e.lineno})
    except (Exception, SystemExit) as e:
        text = str(e) or type(e).__name__
        return json.dumps({'error': f"{type(e).__name__}: {text}"[:400], 'kind': 'unsupported' if 'not available here' in text else 'failed', 'line': _where(e)})
    finally:
        sys.stdout = real
    clean = lambda v: None if v is None or not math.isfinite(float(v)) else float(v)
    return json.dumps({'title': _made['title'], 'isStrategy': _made['isStrategy'], 'isOverlay': _made['isOverlay'], 'levels': _made['levels'], 'notes': _made['notes'],
                       'lines': [{**l, 'values': [clean(v) for v in l['values']]} for l in _made['lines']],
                       'events': [{**e, 'at': sorted(e['at'])} for e in _made['events'].values()],
                       'trades': [{k: clean(v) if k in ('entry', 'exit', 'stop', 'target', 'size', 'entrySize') else v if isinstance(v, (bool, str)) else int(v) for k, v in t.items()} for t in _made['trades']]})


def _where(e):
    line, tb = None, e.__traceback__
    while tb:
        if tb.tb_frame.f_code.co_filename == '<code>':
            line = tb.tb_lineno
        tb = tb.tb_next
    return line

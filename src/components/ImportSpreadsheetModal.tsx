import React, { useState, useMemo } from 'react';
import { TradingSystem, BacktestTrade } from '../types';
import { detectColumns, isDayFirst, parseDate, parseNumber, parseSpreadsheetText, parseTime } from '../spreadsheet';
import { X, FileSpreadsheet, Upload, ClipboardPaste, Link2, Check, AlertCircle, RefreshCw, Download, Copy, FileText } from 'lucide-react';
import { sideOf } from '../words';

const parseDirection = (val: string | undefined): 'long' | 'short' | undefined => {
  if (!val) return undefined;
  const clean = val.trim().toLowerCase();
  if (clean.startsWith('l') || clean.includes('buy') || clean.includes('bull') || clean.includes('up')) {
    return 'long';
  }
  if (clean.startsWith('s') || clean.includes('sell') || clean.includes('bear') || clean.includes('down')) {
    return 'short';
  }
  return undefined;
};

const parseOutcome = (val: string | undefined): 'win' | 'loss' | 'breakeven' | '' => {
  if (!val) return '';
  const clean = val.trim().toLowerCase();
  if (clean.startsWith('w') || clean.includes('win') || clean.includes('won') || clean.includes('profit')) {
    return 'win';
  }
  if (clean.startsWith('l') || clean.includes('lost') || clean.includes('loss') || clean.includes('deficit')) {
    return 'loss';
  }
  if (clean.startsWith('b') || clean.includes('be') || clean.includes('break') || clean.includes('even')) {
    return 'breakeven';
  }
  return '';
};

function convertTradesToCSV(trades: BacktestTrade[]): string {
  const headers = [
    'Trade Number',
    'Pair/Asset',
    'Direction',
    'Entry Price',
    'Stop Loss',
    'Exit Price',
    'Outcome',
    'R-Multiple',
    'Date',
    'Time',
    'Duration (Mins)',
    'Notes'
  ];

  const escapeCSVCell = (val: any): string => {
    if (val === undefined || val === null) return '';
    const cleanStr = String(val).trim();
    if (cleanStr.includes(',') || cleanStr.includes('\n') || cleanStr.includes('"')) {
      return `"${cleanStr.replace(/"/g, '""')}"`;
    }
    return cleanStr;
  };

  const rows = trades.map(t => [
    t.tradeNumber,
    t.pair || '',
    t.direction || '',
    t.entryPrice !== undefined ? t.entryPrice : '',
    t.stopLoss !== undefined ? t.stopLoss : '',
    t.exitPrice !== undefined ? t.exitPrice : '',
    t.outcome || '',
    t.rMultiple !== undefined ? t.rMultiple : '',
    t.date || '',
    t.time || '',
    t.duration !== undefined ? t.duration : '',
    t.notes || ''
  ]);

  const csvContent = [
    headers.join(','),
    ...rows.map(row => row.map(escapeCSVCell).join(','))
  ].join('\n');

  return csvContent;
}

function convertTradesToTSV(trades: BacktestTrade[]): string {
  const headers = [
    'Trade Number',
    'Pair/Asset',
    'Direction',
    'Entry Price',
    'Stop Loss',
    'Exit Price',
    'Outcome',
    'R-Multiple',
    'Date',
    'Time',
    'Duration (Mins)',
    'Notes'
  ];

  const cleanTSVCell = (val: any): string => {
    if (val === undefined || val === null) return '';
    return String(val).replace(/\t/g, ' ').replace(/\r?\n/g, ' ').trim();
  };

  const rows = trades.map(t => [
    t.tradeNumber,
    t.pair || '',
    t.direction || '',
    t.entryPrice !== undefined ? t.entryPrice : '',
    t.stopLoss !== undefined ? t.stopLoss : '',
    t.exitPrice !== undefined ? t.exitPrice : '',
    t.outcome || '',
    t.rMultiple !== undefined ? t.rMultiple : '',
    t.date || '',
    t.time || '',
    t.duration !== undefined ? t.duration : '',
    t.notes || ''
  ]);

  const tsvContent = [
    headers.join('\t'),
    ...rows.map(row => row.map(cleanTSVCell).join('\t'))
  ].join('\n');

  return tsvContent;
}

interface ImportSpreadsheetModalProps {
  onClose: () => void;
  targetSystem?: TradingSystem | null;
  onSaveNewSystem?: (system: TradingSystem) => void;
  onUpdateExistingTrades?: (updatedTrades: BacktestTrade[]) => void;
  existingTrades?: BacktestTrade[];
}

export const ImportSpreadsheetModal: React.FC<ImportSpreadsheetModalProps> = ({
  onClose,
  targetSystem,
  onSaveNewSystem,
  onUpdateExistingTrades,
  existingTrades = []
}) => {
  const [activeSourceType, setActiveSourceType] = useState<'file' | 'link' | 'paste'>('file');
  const [modalAction, setModalAction] = useState<'import' | 'export'>('import');
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  
  // States
  const [sheetUrl, setSheetUrl] = useState('');
  const [pastedData, setPastedData] = useState('');
  const [isFetchingLink, setIsFetchingLink] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState('');

  const tradesToExport = useMemo(() => {
    if (existingTrades && existingTrades.length > 0) return existingTrades;
    if (targetSystem && targetSystem.backtests && targetSystem.backtests.length > 0) {
      return targetSystem.backtests;
    }
    return [];
  }, [existingTrades, targetSystem]);

  const handleCSVDownload = () => {
    const filename = targetSystem 
      ? `${targetSystem.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_backtests` 
      : 'backtest_trades_export';
    
    const csv = convertTradesToCSV(tradesToExport);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleJSONDownload = () => {
    const filename = targetSystem 
      ? `${targetSystem.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_backup` 
      : 'backtest_trades_backup';
    const blob = new Blob([JSON.stringify({
      exportedAt: new Date().toISOString(),
      systemName: targetSystem ? targetSystem.name : 'Active System Workspace',
      recordsCount: tradesToExport.length,
      trades: tradesToExport
    }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyTSVClipboard = async () => {
    try {
      const tsvContent = convertTradesToTSV(tradesToExport);
      await navigator.clipboard.writeText(tsvContent);
      setCopyFeedback('Copied. Paste it in Google Sheets or Excel.');
      setTimeout(() => setCopyFeedback(null), 5000);
    } catch (err) {
      setCopyFeedback('Your browser did not let the app copy. Download the CSV file instead.');
    }
  };
  
  const [systemNameInput, setSystemNameInput] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedRows, setParsedRows] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [showMappingStep, setShowMappingStep] = useState(false);
  const [mergeOption, setMergeOption] = useState<'append' | 'replace'>('append');

  const [columnMappings, setColumnMappings] = useState<Record<string, number>>({
    pair: -1,
    direction: -1,
    entryPrice: -1,
    stopLoss: -1,
    exitPrice: -1,
    outcome: -1,
    rMultiple: -1,
    date: -1,
    time: -1,
    duration: -1,
    notes: -1
  });

  const isNewSystemCreation = !targetSystem;

  // File picker handler
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setParseError(null);
    const file = e.target.files?.[0];
    if (file) {
      // Strip extension, replace underscores / symbols with spaces for system name candidacy
      const rawName = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
      const prettyName = rawName.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      setUploadedFileName(file.name);
      setSystemNameInput(prettyName);

      const reader = new FileReader();
      reader.onload = (evt) => {
        const text = evt.target?.result as string;
        if (!text) {
          setParseError("This file is empty, or it is not a spreadsheet the app can read.");
          return;
        }

        // An Excel workbook or a picture, which is no text whatever its name says
        if (text.includes('\0') || text.startsWith('PK\u0003\u0004')) {
          setParseError("This file could not be read. Try again, or save it as CSV first.");
          return;
        }

        const rows = parseSpreadsheetText(text);
        if (rows.length === 0) {
          setParseError("No rows were found in this file.");
          return;
        }

        setParsedRows(rows);
        const autoMaps = detectColumns(rows[0]);
        setColumnMappings({
          pair: autoMaps['pair'] ?? -1,
          direction: autoMaps['direction'] ?? -1,
          entryPrice: autoMaps['entryPrice'] ?? -1,
          stopLoss: autoMaps['stopLoss'] ?? -1,
          exitPrice: autoMaps['exitPrice'] ?? -1,
          outcome: autoMaps['outcome'] ?? -1,
          rMultiple: autoMaps['rMultiple'] ?? -1,
          date: autoMaps['date'] ?? -1,
          time: autoMaps['time'] ?? -1,
          duration: autoMaps['duration'] ?? -1,
          notes: autoMaps['notes'] ?? -1
        });
        
        setShowMappingStep(true);
      };
      reader.onerror = () => {
        setParseError("This file could not be read. Try again, or save it as CSV first.");
      };
      reader.readAsText(file);
    }
  };

  const handleAnalyzePasted = () => {
    setParseError(null);
    if (!pastedData.trim()) {
      setParseError('Paste your rows first.');
      return;
    }
    const rows = parseSpreadsheetText(pastedData);
    if (rows.length === 0) {
      setParseError('No rows were found in what you pasted.');
      return;
    }
    setParsedRows(rows);
    
    // Set a default name for newly created system if none chosen
    if (!systemNameInput) {
      setSystemNameInput("Custom Pasted System");
    }

    const autoMaps = detectColumns(rows[0]);
    setColumnMappings({
      pair: autoMaps['pair'] ?? -1,
      direction: autoMaps['direction'] ?? -1,
      entryPrice: autoMaps['entryPrice'] ?? -1,
      stopLoss: autoMaps['stopLoss'] ?? -1,
      exitPrice: autoMaps['exitPrice'] ?? -1,
      outcome: autoMaps['outcome'] ?? -1,
      rMultiple: autoMaps['rMultiple'] ?? -1,
      date: autoMaps['date'] ?? -1,
      time: autoMaps['time'] ?? -1,
      duration: autoMaps['duration'] ?? -1,
      notes: autoMaps['notes'] ?? -1
    });

    setShowMappingStep(true);
  };

  const handleFetchGoogleSheetsUrl = async () => {
    setParseError(null);
    setIsFetchingLink(true);
    if (!sheetUrl.trim()) {
      setParseError('Paste a Google Sheets link first.');
      setIsFetchingLink(false);
      return;
    }

    const sheetIdMatch = sheetUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
    if (!sheetIdMatch) {
      setParseError('This is not a Google Sheets link. Copy it from the address bar of your sheet.');
      setIsFetchingLink(false);
      return;
    }

    const sheetId = sheetIdMatch[1];
    const gidMatch = sheetUrl.match(/[#&?]gid=([0-9]+)/);
    const gid = gidMatch ? gidMatch[1] : null;
    
    const exportUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gid ? `&gid=${gid}` : ''}`;

    try {
      const response = await fetch(exportUrl);
      if (!response.ok) {
        throw new Error(`Google Sheets responded with status ${response.status}`);
      }
      
      const csvText = await response.text();
      const rows = parseSpreadsheetText(csvText);
      if (rows.length === 0) {
        setParseError('This sheet is empty.');
        setIsFetchingLink(false);
        return;
      }
      
      setParsedRows(rows);
      
      if (!systemNameInput) {
        setSystemNameInput("Shared Google Sheet System");
      }

      const autoMaps = detectColumns(rows[0]);
      setColumnMappings({
        pair: autoMaps['pair'] ?? -1,
        direction: autoMaps['direction'] ?? -1,
        entryPrice: autoMaps['entryPrice'] ?? -1,
        stopLoss: autoMaps['stopLoss'] ?? -1,
        exitPrice: autoMaps['exitPrice'] ?? -1,
        outcome: autoMaps['outcome'] ?? -1,
        rMultiple: autoMaps['rMultiple'] ?? -1,
        date: autoMaps['date'] ?? -1,
        time: autoMaps['time'] ?? -1,
        duration: autoMaps['duration'] ?? -1,
        notes: autoMaps['notes'] ?? -1
      });
      
      setShowMappingStep(true);
    } catch (err: any) {
      console.warn('Sheets download failed: ', err);
      setParseError('The sheet could not be opened. Share it as "Anyone with the link", or use a file or copy and paste.');
    } finally {
      setIsFetchingLink(false);
    }
  };

  const handleExecuteImport = () => {
    // Process ALL rows starting from header offset
    const startIndex = hasHeader ? 1 : 0;
    const importedList: BacktestTrade[] = [];
    const dayFirst = isDayFirst(parsedRows.slice(startIndex).map(row => row[columnMappings.date] ?? ''));
    const baseLength = (isNewSystemCreation || mergeOption === 'replace') ? 0 : existingTrades.length;

    for (let i = startIndex; i < parsedRows.length; i++) {
      const row = parsedRows[i];
      if (!row || row.length === 0 || row.every(c => c === '')) continue;

      let pairVal = '';
      if (columnMappings.pair !== -1 && row[columnMappings.pair]) {
        pairVal = row[columnMappings.pair].trim().toUpperCase();
      }

      const dirRaw = columnMappings.direction !== -1 && row[columnMappings.direction] ? row[columnMappings.direction] : '';
      let dirVal = parseDirection(dirRaw);

      let entryPriceVal: number | '' = '';
      if (columnMappings.entryPrice !== -1 && row[columnMappings.entryPrice]) {
        entryPriceVal = parseNumber(row[columnMappings.entryPrice]);
      }

      let stopLossVal: number | '' = '';
      if (columnMappings.stopLoss !== -1 && row[columnMappings.stopLoss]) {
        stopLossVal = parseNumber(row[columnMappings.stopLoss]);
      }

      let exitPriceVal: number | '' = '';
      if (columnMappings.exitPrice !== -1 && row[columnMappings.exitPrice]) {
        exitPriceVal = parseNumber(row[columnMappings.exitPrice]);
      }

      const outcomeRaw = columnMappings.outcome !== -1 && row[columnMappings.outcome] ? row[columnMappings.outcome] : '';
      let outcomeVal = parseOutcome(outcomeRaw);

      let rMultipleVal: number | '' = '';
      if (columnMappings.rMultiple !== -1 && row[columnMappings.rMultiple]) {
        rMultipleVal = parseNumber(row[columnMappings.rMultiple]);
      }

      // Notes, Date, and Time
      const notesVal = columnMappings.notes !== -1 && row[columnMappings.notes] ? row[columnMappings.notes].trim() : '';
      const dateRaw = columnMappings.date !== -1 && row[columnMappings.date] ? row[columnMappings.date].trim() : '';
      const dateVal = parseDate(dateRaw, dayFirst); // Convert to input-supported YYYY-MM-DD format!

      const timeRaw = columnMappings.time !== -1 && row[columnMappings.time] ? row[columnMappings.time].trim() : '';
      const timeVal = parseTime(timeRaw); // Convert to input-supported HH:MM 24-hr format!

      let durationVal: number | '' = '';
      if (columnMappings.duration !== -1 && row[columnMappings.duration]) {
        const clean = row[columnMappings.duration].replace(/[^0-9]/g, '');
        const parsed = parseInt(clean, 10);
        if (!isNaN(parsed)) durationVal = parsed;
      }

      // Calculations if values are omitted
      const entryNum = typeof entryPriceVal === 'number' ? entryPriceVal : NaN;
      const exitNum = typeof exitPriceVal === 'number' ? exitPriceVal : NaN;
      const stopNum = typeof stopLossVal === 'number' ? stopLossVal : NaN;

      // A file without directions tells them by the result, or else by the side of the stop
      if (!dirVal && !isNaN(entryNum)) {
        const known = outcomeVal || (rMultipleVal === '' ? '' : rMultipleVal > 0 ? 'win' : rMultipleVal < 0 ? 'loss' : '');
        if (!isNaN(exitNum) && exitNum !== entryNum && (known === 'win' || known === 'loss')) dirVal = (exitNum > entryNum) === (known === 'win') ? 'long' : 'short';
        else if (!isNaN(stopNum) && stopNum !== entryNum) dirVal = stopNum < entryNum ? 'long' : 'short';
      }
      // A stop that was moved into profit no longer says what was risked
      const isStopMoved = !isNaN(entryNum) && !isNaN(stopNum) && (dirVal === 'long' ? stopNum > entryNum : stopNum < entryNum);

      if (!isNaN(entryNum) && !isNaN(exitNum)) {
        if (!outcomeVal) {
          if (exitNum === entryNum) {
            outcomeVal = 'breakeven';
          } else if (dirVal === 'long') {
            outcomeVal = exitNum > entryNum ? 'win' : 'loss';
          } else {
            outcomeVal = exitNum < entryNum ? 'win' : 'loss';
          }
        }

        if (rMultipleVal === '') {
          if (!isNaN(stopNum)) {
            if (dirVal === 'long') {
              const risk = entryNum - stopNum;
              if (risk > 0) {
                rMultipleVal = Number(((exitNum - entryNum) / risk).toFixed(2));
              }
            } else {
              const risk = stopNum - entryNum;
              if (risk > 0) {
                rMultipleVal = Number(((entryNum - exitNum) / risk).toFixed(2));
              }
            }
          } else {
            if (outcomeVal === 'win') rMultipleVal = 2.0;
            else if (outcomeVal === 'loss') rMultipleVal = -1.0;
            else if (outcomeVal === 'breakeven') rMultipleVal = 0.0;
          }
        }
      }

      if (rMultipleVal === '' && outcomeVal && !(isStopMoved && !isNaN(exitNum))) {
        if (outcomeVal === 'win') rMultipleVal = 2.0;
        else if (outcomeVal === 'loss') rMultipleVal = -1.0;
        else if (outcomeVal === 'breakeven') rMultipleVal = 0.0;
      }

      // Ensure date and time are never unmapped so that Hourly and Weekly Heatmap Clustering works out of the box
      let finalDateVal = dateVal;
      if (!finalDateVal) {
        try {
          finalDateVal = new Date().toISOString().split('T')[0];
        } catch (e) {
          finalDateVal = '2026-06-12';
        }
      }

      let finalTimeVal = timeVal;
      if (!finalTimeVal) {
        // Fallback to a default standard trading hour (10:00 AM) if none provided
        finalTimeVal = '10:00';
      }

      importedList.push({
        id: `bt-trade-${Math.random().toString(36).substr(2, 9)}`,
        tradeNumber: baseLength + importedList.length + 1,
        pair: pairVal || undefined,
        direction: dirVal,
        entryPrice: isNaN(entryPriceVal as number) ? '' : entryPriceVal,
        stopLoss: isNaN(stopLossVal as number) ? '' : stopLossVal,
        exitPrice: isNaN(exitPriceVal as number) ? '' : exitPriceVal,
        outcome: outcomeVal || '',
        rMultiple: rMultipleVal,
        notes: notesVal || '',
        date: finalDateVal,
        time: finalTimeVal,
        duration: isNaN(durationVal as number) ? '' : durationVal
      });
    }

    if (isNewSystemCreation) {
      if (!onSaveNewSystem) return;

      const newSystem: TradingSystem = {
        id: `system-${Math.random().toString(36).substr(2, 9)}`,
        name: (systemNameInput || 'Spreadsheet Import Scheme').trim(),
        description: `Imported with ${importedList.length} robust backtest records from spreadsheet.`,
        notes: `Import metadata:\n- Records count: ${importedList.length}\n- Native Import Timestamp: ${new Date().toLocaleString()}\n- Double click to define setup guidelines...`,
        images: ['breakout_pattern', 'reversal_pattern', 'trend_pullback_pattern'],
        backtests: importedList,
        createdAt: new Date().toISOString()
      };

      onSaveNewSystem(newSystem);
    } else {
      if (!onUpdateExistingTrades) return;

      let resultTrades: BacktestTrade[] = [];
      if (mergeOption === 'replace') {
        resultTrades = importedList;
      } else {
        resultTrades = [...existingTrades, ...importedList].map((t, index) => ({
          ...t,
          tradeNumber: index + 1
        }));
      }

      onUpdateExistingTrades(resultTrades);
    }

    onClose();
  };

  const rowCount = hasHeader ? Math.max(0, parsedRows.length - 1) : parsedRows.length;
  const columnField = (field: keyof typeof columnMappings, label: string, none = 'Not in my file') => (
    <label className="field">
      <span>{label}</span>
      <select value={columnMappings[field]} onChange={e => setColumnMappings(p => ({ ...p, [field]: Number(e.target.value) }))}>
        <option value={-1}>{none}</option>
        {parsedRows[0]?.map((col, idx) => <option key={idx} value={idx}>{idx + 1}: {col || 'Empty'}</option>)}
      </select>
    </label>
  );
  const choose = (source: typeof activeSourceType) => { setActiveSourceType(source); setParseError(null); };

  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Import or export trades">
        <header className="sheet-head">
          <FileSpreadsheet />
          <div>
            <h3>{modalAction === 'import' ? 'Import trades' : 'Export trades'}</h3>
            <p>{modalAction === 'import' && isNewSystemCreation ? 'Into a new trading system' : targetSystem?.name || 'Your trading system'}</p>
          </div>
          <button type="button" onClick={onClose} className="replay-icon" aria-label="Close"><X className="w-4 h-4" /></button>
        </header>

        <div className="sheet-body">
          {!showMappingStep && (
            <div className="replay-segment">
              <button type="button" aria-pressed={modalAction === 'import'} onClick={() => { setModalAction('import'); setParseError(null); }}>Import</button>
              <button type="button" aria-pressed={modalAction === 'export'} onClick={() => { setModalAction('export'); setParseError(null); }}>Export</button>
            </div>
          )}

          {parseError && <p role="alert" className="sheet-alert"><AlertCircle />{parseError}</p>}

          {modalAction === 'export' ? (
            <>
              {copyFeedback && <p role="status" className="sheet-note"><Check />{copyFeedback}</p>}
              {tradesToExport.length === 0 ? (
                <p className="sheet-empty">This system has no trades yet. Add or import some, then you can export them here.</p>
              ) : (
                <>
                  <div className="sheet-choices">
                    <button type="button" onClick={handleCSVDownload}><Download /><strong>Download CSV</strong><span>For Excel and most other apps</span></button>
                    <button type="button" onClick={handleCopyTSVClipboard}><Copy /><strong>Copy for a sheet</strong><span>Then paste it in Google Sheets or Excel</span></button>
                    <button type="button" onClick={handleJSONDownload}><FileText /><strong>Download JSON</strong><span>Everything in this system, to import again later</span></button>
                  </div>
                  <div className="space-y-2">
                    <h4 className="sheet-title">The first {Math.min(5, tradesToExport.length)} of {tradesToExport.length} trades</h4>
                    <div className="sheet-table">
                      <table>
                        <thead><tr><th>#</th><th>Market</th><th>Side</th><th>Entry</th><th>Exit</th><th>Result</th></tr></thead>
                        <tbody>
                          {tradesToExport.slice(0, 5).map((t, idx) => (
                            <tr key={idx}>
                              <td>{t.tradeNumber}</td>
                              <td className="uppercase">{t.pair || '-'}</td>
                              <td className={t.direction === 'long' ? 'text-emerald-400' : t.direction === 'short' ? 'text-rose-400' : ''}>{t.direction ? sideOf(t.direction) : '-'}</td>
                              <td>{t.entryPrice || '-'}</td>
                              <td>{t.exitPrice || '-'}</td>
                              <td className={t.outcome === 'win' ? 'text-emerald-400' : t.outcome === 'loss' ? 'text-rose-400' : ''}>{t.rMultiple !== '' ? `${t.rMultiple}R` : '-'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </>
          ) : !showMappingStep ? (
            <>
              {isNewSystemCreation && (
                <label className="field">
                  <span>Name of the new system</span>
                  <input type="text" value={systemNameInput} onChange={(e) => setSystemNameInput(e.target.value)} placeholder="Such as: London breakout" />
                </label>
              )}

              <div className="sheet-choices">
                <button type="button" aria-pressed={activeSourceType === 'file'} onClick={() => choose('file')}><Upload /><strong>A file</strong><span>CSV from Excel, MetaTrader or TradingView</span></button>
                <button type="button" aria-pressed={activeSourceType === 'paste'} onClick={() => choose('paste')}><ClipboardPaste /><strong>Copy and paste</strong><span>Rows from any spreadsheet</span></button>
                <button type="button" aria-pressed={activeSourceType === 'link'} onClick={() => choose('link')}><Link2 /><strong>Google Sheets link</strong><span>A sheet that you share by link</span></button>
              </div>

              {activeSourceType === 'file' && (
                <div className="sheet-empty">
                  <p>{uploadedFileName || 'Pick a .csv, .tsv or .txt file with any number of trades.'}</p>
                  <label className="replay-button is-strong">
                    <Upload className="w-4 h-4" />Choose a file
                    <input type="file" accept=".csv,.tsv,.txt" onChange={handleFileChange} className="sr-only" />
                  </label>
                </div>
              )}

              {activeSourceType === 'paste' && (
                <div className="space-y-3">
                  <label className="field">
                    <span>Your rows</span>
                    <textarea rows={7} placeholder="Copy the cells in your spreadsheet and paste them here" value={pastedData} onChange={e => setPastedData(e.target.value)} />
                  </label>
                  <button type="button" onClick={handleAnalyzePasted} className="replay-button is-strong w-full">Read my rows</button>
                </div>
              )}

              {activeSourceType === 'link' && (
                <div className="space-y-3">
                  <label className="field">
                    <span>Link to your sheet</span>
                    <input type="url" placeholder="https://docs.google.com/spreadsheets/..." value={sheetUrl} onChange={e => setSheetUrl(e.target.value)} />
                  </label>
                  <p className="text-xs text-zinc-400">In Google Sheets, open Share and choose “Anyone with the link”. Viewer is enough.</p>
                  <button type="button" onClick={handleFetchGoogleSheetsUrl} disabled={isFetchingLink} className="replay-button is-strong w-full">
                    {isFetchingLink && <RefreshCw className="w-4 h-4 animate-spin" />}{isFetchingLink ? 'Opening the sheet' : 'Read my sheet'}
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="space-y-2">
                <h4 className="sheet-title">{parsedRows.length} rows found. The first 3:</h4>
                <div className="sheet-table">
                  <table>
                    <thead><tr>{parsedRows[0]?.map((_, colIdx) => <th key={colIdx}>{colIdx + 1}</th>)}</tr></thead>
                    <tbody>
                      {parsedRows.slice(0, 3).map((row, rowIdx) => <tr key={rowIdx}>{row.map((cell, cellIdx) => <td key={cellIdx}>{cell || '-'}</td>)}</tr>)}
                    </tbody>
                  </table>
                </div>
              </div>

              <label className="sheet-check">
                <input type="checkbox" checked={hasHeader} onChange={e => setHasHeader(e.target.checked)} />
                <span>The first row holds the column names</span>
              </label>

              {!isNewSystemCreation && (
                <div className="space-y-2">
                  <h4 className="sheet-title">Your trades in this system</h4>
                  <div className="replay-segment">
                    <button type="button" aria-pressed={mergeOption === 'append'} onClick={() => setMergeOption('append')}>Keep them and add these</button>
                    <button type="button" aria-pressed={mergeOption === 'replace'} onClick={() => setMergeOption('replace')}>Replace them</button>
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <h4 className="sheet-title">Which column holds what?</h4>
                <div className="sheet-fields">
                  {columnField('pair', 'Market')}
                  {columnField('direction', 'Buy or sell', 'Not in my file (buy)')}
                  {columnField('entryPrice', 'Entry')}
                  {columnField('stopLoss', 'Stop loss')}
                  {columnField('exitPrice', 'Exit')}
                  {columnField('outcome', 'Win or loss', 'Work it out from the prices')}
                  {columnField('rMultiple', 'Result in R', 'Work it out from the prices')}
                  {columnField('date', 'Date')}
                  {columnField('time', 'Time')}
                  {columnField('duration', 'Minutes open')}
                  {columnField('notes', 'Notes')}
                </div>
              </div>
            </>
          )}
        </div>

        {(modalAction === 'export' || showMappingStep) && (
          <footer className="sheet-foot">
            {modalAction === 'export' ? (
              <button type="button" onClick={onClose} className="replay-button">Done</button>
            ) : (
              <>
                <button type="button" onClick={() => setShowMappingStep(false)} className="replay-button">Back</button>
                <button type="button" onClick={handleExecuteImport} className="replay-button is-strong"><Check className="w-4 h-4" />Import {rowCount} trades</button>
              </>
            )}
          </footer>
        )}
      </div>
    </div>
  );
};

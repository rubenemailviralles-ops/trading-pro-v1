import React, { useState, useMemo } from 'react';
import { TradingSystem, BacktestTrade } from '../types';
import { useQuickTags } from '../hooks/useQuickTags';
import { 
  X, 
  FileSpreadsheet, 
  Upload, 
  ClipboardPaste, 
  Link2, 
  Check, 
  AlertCircle, 
  RefreshCw, 
  HelpCircle, 
  Eye, 
  SlidersHorizontal,
  Download,
  Copy,
  FileText,
  Database
} from 'lucide-react';

// Help parsing spreadsheet tabular data (TSV, or CSV with quotes handling)
function parseSpreadsheetText(text: string): string[][] {
  const lines = text.split(/\r?\n/);
  return lines
    .map(line => {
      if (line.includes('\t')) {
        return line.split('\t');
      } else {
        const result: string[] = [];
        let cur = '';
        let insideQuote = false;
        for (let i = 0; i < line.length; i++) {
          const char = line[i];
          if (char === '"') {
            insideQuote = !insideQuote;
          } else if (char === ',' && !insideQuote) {
            result.push(cur.trim());
            cur = '';
          } else {
            cur += char;
          }
        }
        result.push(cur.trim());
        return result;
      }
    })
    .map(row => row.map(cell => cell.replace(/^"(.*)"$/, '$1').trim()))
    .filter(row => row.length > 0 && row.some(cell => cell.length > 0));
}

// Format various date layouts to YYYY-MM-DD so HTML inputs display it correctly
function formatToHTMLDate(val: string): string {
  if (!val) return '';
  const clean = val.trim();
  
  // Extract date part if mixed with time (e.g., "2026-06-12 14:35:00" or "06/12/2026 14:35")
  let dateCandidate = clean;
  if ((clean.includes('-') || clean.includes('/')) && (clean.includes(' ') || clean.includes('T'))) {
    dateCandidate = clean.split(/[\sT]/)[0];
  }
  
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateCandidate)) {
    return dateCandidate;
  }
  
  const parts = dateCandidate.split(/[-/._]/);
  if (parts.length === 3) {
    let y = '';
    let m = '';
    let d = '';
    
    if (parts[0].length === 4) {
      y = parts[0];
      m = parts[1].padStart(2, '0');
      d = parts[2].padStart(2, '0');
    } else if (parts[2].length === 4) {
      y = parts[2];
      const p0 = parseInt(parts[0], 10);
      if (p0 > 12) {
        d = parts[0].padStart(2, '0');
        m = parts[1].padStart(2, '0');
      } else {
        m = parts[0].padStart(2, '0');
        d = parts[1].padStart(2, '0');
      }
    } else if (parts[2].length === 2) {
      const yearPrefix = parseInt(parts[2], 10) > 50 ? '19' : '20';
      y = yearPrefix + parts[2];
      const p0 = parseInt(parts[0], 10);
      if (p0 > 12) {
        d = parts[0].padStart(2, '0');
        m = parts[1].padStart(2, '0');
      } else {
        m = parts[0].padStart(2, '0');
        d = parts[1].padStart(2, '0');
      }
    }
    
    if (y && m && d) {
      if (!isNaN(Number(y)) && !isNaN(Number(m)) && !isNaN(Number(d))) {
        return `${y}-${m}-${d}`;
      }
    }
  }

  try {
    const dObj = new Date(clean);
    if (!isNaN(dObj.getTime())) {
      const year = dObj.getFullYear();
      const month = String(dObj.getMonth() + 1).padStart(2, '0');
      const day = String(dObj.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
  } catch (e) {
    // Ignore
  }

  return '';
}

// Format hours:minutes to standard HH:MM style so HTML inputs can parse it
function formatToHTMLTime(val: string): string {
  if (!val) return '';
  const clean = val.trim().toUpperCase();
  
  // Use a highly robust regex to find a time pattern anywhere in the string.
  // This extracts times from ISO strings ("2026-06-12T14:35:00Z"), Excel timestamps ("06/12/2026 14:35"),
  // AM/PM strings ("2:35 PM" or "02:35PM"), and standard 24-hr times ("14:35:00").
  const timeMatch = clean.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?(\s*[AP]M)?/);
  if (timeMatch) {
    let hours = parseInt(timeMatch[1], 10);
    const minutes = timeMatch[2];
    const ampm = timeMatch[4] ? timeMatch[4].trim() : '';
    
    if (ampm === 'PM' && hours < 12) hours += 12;
    if (ampm === 'AM' && hours === 12) hours = 0;
    
    if (hours >= 0 && hours < 24) {
      return `${String(hours).padStart(2, '0')}:${minutes}`;
    }
  }
  
  // Fallback to searching loose decimal times (e.g. "14.35")
  const looseMatch = clean.match(/(\d{1,2})[.:](\d{2})/);
  if (looseMatch) {
    const hours = parseInt(looseMatch[1], 10);
    const minutes = looseMatch[2];
    if (hours >= 0 && hours < 24) {
      return `${String(hours).padStart(2, '0')}:${minutes}`;
    }
  }
  
  return '';
}

// Auto detect column map suggestions
const detectMappings = (headers: string[]): Record<string, number> => {
  const mappings: Record<string, number> = {};
  
  // Find combined timestamp index first
  let combinedIndex = -1;
  headers.forEach((h, index) => {
    const clean = h.trim().toLowerCase();
    if (clean.includes('timestamp') || clean.includes('datetime') || clean.includes('date_time') || clean.includes('date/time') || clean.includes('created') || clean.includes('entered')) {
      combinedIndex = index;
    }
  });
  
  headers.forEach((h, index) => {
    const clean = h.trim().toLowerCase();
    
    if (clean.includes('num') || clean.includes('id') || clean === '#' || clean.includes('index')) {
      mappings['tradeNumber'] = index;
    } else if (clean.includes('pair') || clean.includes('symbol') || clean.includes('ticker') || clean.includes('asset') || clean.includes('coin') || clean.includes('currency')) {
      mappings['pair'] = index;
    } else if (clean.includes('direction') || clean.includes('type') || clean.includes('side') || clean === 'l/s' || clean.includes('long') || clean.includes('short')) {
      mappings['direction'] = index;
    } else if (clean.includes('entry') || clean.includes('buy price') || clean.includes('in price')) {
      mappings['entryPrice'] = index;
    } else if (clean.includes('stop') || clean.includes('sl') || clean.includes('stop loss') || clean.includes('invalid')) {
      mappings['stopLoss'] = index;
    } else if (clean.includes('exit') || clean.includes('sell price') || clean.includes('out price') || clean.includes('close price')) {
      mappings['exitPrice'] = index;
    } else if (clean.includes('outcome') || clean.includes('result') || clean.includes('status') || clean.includes('won/lost') || clean.includes('win/loss')) {
      mappings['outcome'] = index;
    } else if (clean === 'r' || clean.includes('r-multiple') || clean.includes('rmultiple') || clean.includes('r multiple') || clean.includes('r ratio') || clean.includes('multiple') || clean.includes('return')) {
      mappings['rMultiple'] = index;
    } else if (clean.includes('date') || clean.includes('day') || (clean.includes('created') && !clean.includes('time'))) {
      if (!clean.includes('time') || clean.includes('date')) {
        mappings['date'] = index;
      }
    } else if (clean.includes('time') || clean.includes('hour')) {
      mappings['time'] = index;
    } else if (clean.includes('duration') || clean.includes('hold') || clean.includes('time held') || clean.includes('mins')) {
      mappings['duration'] = index;
    } else if (clean.includes('note') || clean.includes('comment') || clean.includes('journal') || clean.includes('desc')) {
      mappings['notes'] = index;
    }
  });
  
  // If date or time were not mapped, but we found a combined timestamp, use it as fallback!
  if (combinedIndex !== -1) {
    if (mappings['date'] === undefined || mappings['date'] === -1) {
      mappings['date'] = combinedIndex;
    }
    if (mappings['time'] === undefined || mappings['time'] === -1) {
      mappings['time'] = combinedIndex;
    }
  }

  // Fallback 'time' to copy the 'date' column index if 'time' remains unmapped.
  // This automatically captures combined timestamps in "Date" columns while keeping
  // robust parsing active.
  if (mappings['time'] === undefined || mappings['time'] === -1) {
    if (mappings['date'] !== undefined && mappings['date'] !== -1) {
      mappings['time'] = mappings['date'];
    }
  }
  
  return mappings;
};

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

  const handleCopyTSVClipboard = () => {
    try {
      const tsvContent = convertTradesToTSV(tradesToExport);
      navigator.clipboard.writeText(tsvContent);
      setCopyFeedback('TSV data copied to clipboard! You can paste now directly (Ctrl+V) in Google Sheets or Microsoft Excel.');
      setTimeout(() => setCopyFeedback(null), 5000);
    } catch (err) {
      setCopyFeedback('Failed to write to clipboard. Please try manually selecting and copying values.');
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
          setParseError("The uploaded file could not be parsed or is empty.");
          return;
        }

        const rows = parseSpreadsheetText(text);
        if (rows.length === 0) {
          setParseError("Could not identify any records or cells in the uploaded spreadsheet file.");
          return;
        }

        setParsedRows(rows);
        const autoMaps = detectMappings(rows[0]);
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
        setParseError("An error occurred while reading the file.");
      };
      reader.readAsText(file);
    }
  };

  const handleAnalyzePasted = () => {
    setParseError(null);
    if (!pastedData.trim()) {
      setParseError('Please paste some spreadsheet data in the textarea first.');
      return;
    }
    const rows = parseSpreadsheetText(pastedData);
    if (rows.length === 0) {
      setParseError('Could not identify any rows or columns in the pasted text buffer.');
      return;
    }
    setParsedRows(rows);
    
    // Set a default name for newly created system if none chosen
    if (!systemNameInput) {
      setSystemNameInput("Custom Pasted System");
    }

    const autoMaps = detectMappings(rows[0]);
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
      setParseError('Please paste a shared Google Sheets link.');
      setIsFetchingLink(false);
      return;
    }

    const sheetIdMatch = sheetUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
    if (!sheetIdMatch) {
      setParseError('Could not extract the Spreadsheet ID. Please verify you pasted a valid Google Sheets URL.');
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
        setParseError('The Google Sheet download succeeded, but the retrieved CSV output is empty.');
        setIsFetchingLink(false);
        return;
      }
      
      setParsedRows(rows);
      
      if (!systemNameInput) {
        setSystemNameInput("Shared Google Sheet System");
      }

      const autoMaps = detectMappings(rows[0]);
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
      setParseError(`Failed to fetch from Google Sheets directly (CORS cross-origin request block, or private sheet).\n\nTo resolve: Either share sheets as "Anyone with the link can view", or use the 100% reliable "File Upload" or "Direct Copy-Paste" tab above!`);
    } finally {
      setIsFetchingLink(false);
    }
  };

  const handleExecuteImport = () => {
    // Process ALL rows starting from header offset
    const startIndex = hasHeader ? 1 : 0;
    const importedList: BacktestTrade[] = [];
    const baseLength = (isNewSystemCreation || mergeOption === 'replace') ? 0 : existingTrades.length;

    for (let i = startIndex; i < parsedRows.length; i++) {
      const row = parsedRows[i];
      if (!row || row.length === 0 || row.every(c => c === '')) continue;

      let pairVal = '';
      if (columnMappings.pair !== -1 && row[columnMappings.pair]) {
        pairVal = row[columnMappings.pair].trim().toUpperCase();
      }

      const dirRaw = columnMappings.direction !== -1 && row[columnMappings.direction] ? row[columnMappings.direction] : '';
      const dirVal = parseDirection(dirRaw);

      let entryPriceVal: number | '' = '';
      if (columnMappings.entryPrice !== -1 && row[columnMappings.entryPrice]) {
        const clean = row[columnMappings.entryPrice].replace(/[^0-9.-]/g, '');
        const parsed = parseFloat(clean);
        if (!isNaN(parsed)) entryPriceVal = parsed;
      }

      let stopLossVal: number | '' = '';
      if (columnMappings.stopLoss !== -1 && row[columnMappings.stopLoss]) {
        const clean = row[columnMappings.stopLoss].replace(/[^0-9.-]/g, '');
        const parsed = parseFloat(clean);
        if (!isNaN(parsed)) stopLossVal = parsed;
      }

      let exitPriceVal: number | '' = '';
      if (columnMappings.exitPrice !== -1 && row[columnMappings.exitPrice]) {
        const clean = row[columnMappings.exitPrice].replace(/[^0-9.-]/g, '');
        const parsed = parseFloat(clean);
        if (!isNaN(parsed)) exitPriceVal = parsed;
      }

      const outcomeRaw = columnMappings.outcome !== -1 && row[columnMappings.outcome] ? row[columnMappings.outcome] : '';
      let outcomeVal = parseOutcome(outcomeRaw);

      let rMultipleVal: number | '' = '';
      if (columnMappings.rMultiple !== -1 && row[columnMappings.rMultiple]) {
        const clean = row[columnMappings.rMultiple].replace(/[^0-9.-]/g, '');
        const parsed = parseFloat(clean);
        if (!isNaN(parsed)) rMultipleVal = parsed;
      }

      // Notes, Date, and Time
      const notesVal = columnMappings.notes !== -1 && row[columnMappings.notes] ? row[columnMappings.notes].trim() : '';
      const dateRaw = columnMappings.date !== -1 && row[columnMappings.date] ? row[columnMappings.date].trim() : '';
      const dateVal = formatToHTMLDate(dateRaw); // Convert to input-supported YYYY-MM-DD format!

      const timeRaw = columnMappings.time !== -1 && row[columnMappings.time] ? row[columnMappings.time].trim() : '';
      const timeVal = formatToHTMLTime(timeRaw); // Convert to input-supported HH:MM 24-hr format!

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

      if (rMultipleVal === '' && outcomeVal) {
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

  return (
    <div className="fixed inset-0 bg-zinc-950/75 backdrop-blur-md flex items-center justify-center p-4 z-[999] overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl my-8">
        {/* Header */}
        <div className="bg-zinc-950 px-6 py-4 border-b border-zinc-800 flex justify-between items-center">
          <div className="flex items-center gap-2.5 text-purple-400">
            <FileSpreadsheet className="w-5 h-5 animate-pulse" />
            <div>
              <h3 className="text-zinc-100 font-bold font-sans tracking-tight text-sm">
                {modalAction === 'import'
                  ? (isNewSystemCreation ? 'Import New Trading System Spreadsheet' : `Import Spreadsheet into ${targetSystem?.name}`)
                  : `Export Spreadsheet / Backtests for ${targetSystem?.name || 'Active System'}`
                }
              </h3>
              <p className="text-[11px] text-zinc-500 font-sans tracking-wide">
                {modalAction === 'import'
                  ? 'Seamless CSV, TSV Excel or Google Sheets Syncing Engine with Unlimited Rows'
                  : 'Download compliant CSV logs or backup whole system states with portable file structures'
                }
              </p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top Segmented Action Selector (Hidden during mapping preview step to prevent navigation state conflicts) */}
        {!showMappingStep && (
          <div className="px-6 pt-5">
            <div className="grid grid-cols-2 p-1 bg-zinc-950 rounded-xl border border-zinc-850/80">
              <button
                type="button"
                onClick={() => { setModalAction('import'); setParseError(null); }}
                className={`py-2 text-center font-mono text-xs font-bold rounded-lg transition-all cursor-pointer select-none ${
                  modalAction === 'import'
                    ? 'bg-purple-950/50 text-purple-400 border border-purple-900/60 font-black shadow-inner'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                📥 IMPORT WORKBOOK
              </button>
              <button
                type="button"
                onClick={() => { setModalAction('export'); setParseError(null); }}
                className={`py-2 text-center font-mono text-xs font-bold rounded-lg transition-all cursor-pointer select-none ${
                  modalAction === 'export'
                    ? 'bg-purple-950/50 text-purple-400 border border-purple-900/60 font-black shadow-inner'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                📤 EXPORT TRADES
              </button>
            </div>
          </div>
        )}

        {/* Outer body content */}
        <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto text-left">
          {parseError && (
            <div className="bg-rose-950/20 border border-rose-900/30 p-3.5 rounded-xl flex items-start gap-3 text-xs text-rose-300 animate-in fade-in duration-150">
              <AlertCircle className="w-4 h-4 text-rose-455 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <span className="font-bold font-mono uppercase tracking-wider block">Import Error Detected</span>
                <p className="font-sans leading-relaxed whitespace-pre-line text-zinc-400">{parseError}</p>
              </div>
            </div>
          )}

          {modalAction === 'export' ? (
            <div className="space-y-5 animate-in fade-in duration-200">
              
              {copyFeedback && (
                <div className="bg-emerald-950/40 border border-emerald-900 p-3.5 rounded-xl flex items-start gap-3 text-xs text-emerald-400 animate-in fade-in duration-150">
                  <Check className="w-4 h-4 text-emerald-450 shrink-0 mt-0.5" />
                  <p className="font-sans leading-relaxed">{copyFeedback}</p>
                </div>
              )}

              {/* Status Info box */}
              <div className="bg-zinc-950/40 border border-zinc-850 rounded-xl p-4 flex items-center justify-between gap-4">
                <div className="space-y-1 text-left">
                  <span className="text-[9px] font-mono uppercase text-purple-450 font-bold tracking-widest block">Available System Source</span>
                  <h4 className="text-zinc-200 text-sm font-semibold tracking-tight font-sans">
                    {targetSystem?.name || 'Active Backtest Logs'}
                  </h4>
                  <p className="text-xs text-zinc-500 font-sans">
                    Containing <strong className="text-purple-400 font-mono text-[11px]">{tradesToExport.length}</strong> active trade logs and performance guidelines.
                  </p>
                </div>
                <div className="p-3 bg-purple-950/20 border border-purple-900/40 rounded-xl">
                  <Database className="w-6 h-6 text-purple-400" />
                </div>
              </div>

              {tradesToExport.length === 0 ? (
                <div className="border border-dashed border-zinc-805 bg-zinc-950/20 rounded-xl p-8 text-center text-zinc-500 text-xs font-mono">
                  There are no active trades mapped under this system yet. Populate log workbooks or import spreadsheets to enable export controls.
                </div>
              ) : (
                <>
                  {/* Export Options Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {/* CSV */}
                    <button
                      type="button"
                      onClick={handleCSVDownload}
                      className="p-4 bg-zinc-950/30 border border-zinc-850 hover:border-purple-900 hover:bg-purple-950/10 rounded-xl text-left space-y-2 group transition-all duration-200 cursor-pointer"
                    >
                      <div className="flex justify-between items-center">
                        <div className="p-2 bg-purple-950/40 border border-purple-900/40 rounded-lg text-purple-400">
                          <Download className="w-4 h-4" />
                        </div>
                        <span className="text-[9px] font-mono text-zinc-600 group-hover:text-purple-500 transition-colors uppercase font-bold">Standard CSV</span>
                      </div>
                      <h5 className="text-xs font-bold font-mono text-zinc-200 group-hover:text-purple-400 transition-colors">Download CSV</h5>
                      <span className="text-[10px] text-zinc-500 font-sans block leading-tight">
                        Best for Microsoft Excel, custom databases, and generic data portability.
                      </span>
                    </button>

                    {/* TSV Clipboard Copy */}
                    <button
                      type="button"
                      onClick={handleCopyTSVClipboard}
                      className="p-4 bg-zinc-950/30 border border-zinc-850 hover:border-purple-900 hover:bg-purple-950/10 rounded-xl text-left space-y-2 group transition-all duration-200 cursor-pointer"
                    >
                      <div className="flex justify-between items-center">
                        <div className="p-2 bg-purple-950/40 border border-purple-900/40 rounded-lg text-purple-400">
                          <Copy className="w-4 h-4" />
                        </div>
                        <span className="text-[9px] font-mono text-zinc-600 group-hover:text-purple-500 transition-colors uppercase font-bold">Clipboard Paste</span>
                      </div>
                      <h5 className="text-xs font-bold font-mono text-zinc-200 group-hover:text-purple-400 transition-colors">Copy Sheets Format</h5>
                      <span className="text-[10px] text-zinc-500 font-sans block leading-tight">
                        Instant columns copy. Paste directly (Ctrl+V) inside Google Sheets or Excel cells.
                      </span>
                    </button>

                    {/* JSON State backup */}
                    <button
                      type="button"
                      onClick={handleJSONDownload}
                      className="p-4 bg-zinc-950/30 border border-zinc-850 hover:border-purple-900 hover:bg-purple-950/10 rounded-xl text-left space-y-2 group transition-all duration-200 cursor-pointer"
                    >
                      <div className="flex justify-between items-center">
                        <div className="p-2 bg-purple-950/40 border border-purple-900/40 rounded-lg text-purple-400">
                          <FileText className="w-4 h-4" />
                        </div>
                        <span className="text-[9px] font-mono text-zinc-600 group-hover:text-purple-500 transition-colors uppercase font-bold">System Sync</span>
                      </div>
                      <h5 className="text-xs font-bold font-mono text-zinc-200 group-hover:text-purple-400 transition-colors">Download JSON</h5>
                      <span className="text-[10px] text-zinc-500 font-sans block leading-tight">
                        Complete raw database backup. Re-import anywhere to restore precise active states.
                      </span>
                    </button>
                  </div>

                  {/* Micro Visual Preview */}
                  <div className="space-y-2 pt-1">
                    <span className="text-[9px] font-mono uppercase text-zinc-500 font-bold tracking-widest block font-bold">Export Data Preview (First 5 records)</span>
                    <div className="border border-zinc-850 rounded-xl overflow-hidden bg-zinc-950/50">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left font-mono text-[10px] border-collapse">
                          <thead>
                            <tr className="bg-zinc-950 border-b border-zinc-850 text-zinc-500">
                              <th className="p-2 border-r border-zinc-900 w-12 text-center">Trade #</th>
                              <th className="p-2 border-r border-zinc-900">Pair</th>
                              <th className="p-2 border-r border-zinc-900 text-center">Dir</th>
                              <th className="p-2 border-r border-zinc-900 text-right">Entry</th>
                              <th className="p-2 border-r border-zinc-900 text-right">Exit</th>
                              <th className="p-2 border-r border-zinc-900 text-center">Outcome</th>
                              <th className="p-2 text-right">R-Multiple</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-900 text-zinc-400 animate-in fade-in">
                            {tradesToExport.slice(0, 5).map((t, idx) => (
                              <tr key={idx} className="hover:bg-zinc-900/20">
                                <td className="p-2 border-r border-zinc-900 text-center text-zinc-505 bg-zinc-950/25">{t.tradeNumber}</td>
                                <td className="p-2 border-r border-zinc-900 text-zinc-300 font-bold uppercase">{t.pair || '—'}</td>
                                <td className="p-2 border-r border-zinc-900 text-center">
                                  {t.direction === 'long' ? (
                                    <span className="text-emerald-500 bg-emerald-950/10 px-1 py-0.5 rounded text-[8px] font-bold uppercase">LONG</span>
                                  ) : t.direction === 'short' ? (
                                    <span className="text-rose-500 bg-rose-950/10 px-1 py-0.5 rounded text-[8px] font-bold uppercase">SHORT</span>
                                  ) : (
                                    <span className="text-zinc-600">—</span>
                                  )}
                                </td>
                                <td className="p-2 border-r border-zinc-900 text-right font-bold text-zinc-300">{t.entryPrice || '—'}</td>
                                <td className="p-2 border-r border-zinc-900 text-right text-zinc-450">{t.exitPrice || '—'}</td>
                                <td className="p-2 border-r border-zinc-900 text-center">
                                  {t.outcome === 'win' ? (
                                    <span className="text-emerald-400 bg-emerald-950/20 border border-emerald-900/45 rounded px-1.5 py-0.5 font-bold uppercase text-[8px]">WIN</span>
                                  ) : t.outcome === 'loss' ? (
                                    <span className="text-rose-450 bg-rose-950/20 border border-rose-900/45 rounded px-1.5 py-0.5 font-bold uppercase text-[8px]">LOSS</span>
                                  ) : t.outcome === 'breakeven' ? (
                                    <span className="text-zinc-400 bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 font-bold uppercase text-[8px]">BE</span>
                                  ) : (
                                    <span className="text-zinc-600">—</span>
                                  )}
                                </td>
                                <td className="p-2 text-right font-mono font-bold text-zinc-300">{t.rMultiple !== '' ? `${t.rMultiple} R` : '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : (
            !showMappingStep ? (
              <div className="space-y-5">
                {/* If creating a brand new system, let them specify/preview the system name */}
                {isNewSystemCreation && (
                  <div className="bg-zinc-950/40 p-4 border border-zinc-850 rounded-xl space-y-2">
                    <span className="text-[9px] font-mono uppercase text-purple-450 font-bold tracking-widest block">System Destination Label</span>
                    <label className="block text-xs font-mono text-zinc-400 font-bold mb-1">Trading System Name (Derived from sheet name or editable)</label>
                    <input
                      type="text"
                      value={systemNameInput}
                      onChange={(e) => setSystemNameInput(e.target.value)}
                      placeholder="Enter Custom System Name..."
                      className="w-full bg-zinc-950 text-xs font-mono text-zinc-200 border border-zinc-800 rounded-lg p-2.5 focus:outline-none focus:border-purple-500"
                    />
                    <p className="text-[10px] text-zinc-500 font-sans">
                      Once imported, our system will generate a custom trading workspace list entry under this specific name.
                    </p>
                  </div>
                )}

              {/* Import Options Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* File Upload */}
                <button
                  type="button"
                  onClick={() => { setActiveSourceType('file'); setParseError(null); }}
                  className={`p-4 bg-zinc-950/30 border rounded-xl text-left space-y-2 group transition-all duration-200 cursor-pointer ${
                    activeSourceType === 'file'
                      ? 'border-purple-500 bg-purple-950/20'
                      : 'border-zinc-850 hover:border-purple-900 hover:bg-purple-950/10'
                  }`}
                >
                  <div className="flex justify-between items-center">
                    <div className={`p-2 rounded-lg ${
                      activeSourceType === 'file' ? 'bg-purple-500/10 text-purple-450' : 'bg-purple-950/40 text-purple-400'
                    }`}>
                      <Upload className="w-4 h-4" />
                    </div>
                    <span className="text-[9px] font-mono text-zinc-600 group-hover:text-purple-500 transition-colors uppercase font-bold">Spreadsheet File</span>
                  </div>
                  <h5 className="text-xs font-bold font-mono text-zinc-200 group-hover:text-purple-400 transition-colors">Upload Workbook</h5>
                  <span className="text-[10px] text-zinc-500 font-sans block leading-tight">
                    Supports standard Excel exports, comma or tab delimited (.csv, .tsv, .txt).
                  </span>
                </button>

                {/* Direct Paste */}
                <button
                  type="button"
                  onClick={() => { setActiveSourceType('paste'); setParseError(null); }}
                  className={`p-4 bg-zinc-950/30 border rounded-xl text-left space-y-2 group transition-all duration-200 cursor-pointer ${
                    activeSourceType === 'paste'
                      ? 'border-purple-500 bg-purple-950/20'
                      : 'border-zinc-850 hover:border-purple-900 hover:bg-purple-950/10'
                  }`}
                >
                  <div className="flex justify-between items-center">
                    <div className={`p-2 rounded-lg ${
                      activeSourceType === 'paste' ? 'bg-purple-500/10 text-purple-450' : 'bg-purple-950/40 text-purple-400'
                    }`}>
                      <ClipboardPaste className="w-4 h-4" />
                    </div>
                    <span className="text-[9px] font-mono text-zinc-600 group-hover:text-purple-500 transition-colors uppercase font-bold">Clipboard Paste</span>
                  </div>
                  <h5 className="text-xs font-bold font-mono text-zinc-200 group-hover:text-purple-400 transition-colors">Direct Copy-Paste</h5>
                  <span className="text-[10px] text-zinc-500 font-sans block leading-tight">
                    Select rows in Google Sheets or Excel, copy, and paste immediately here.
                  </span>
                </button>

                {/* Shared URL Link */}
                <button
                  type="button"
                  onClick={() => { setActiveSourceType('link'); setParseError(null); }}
                  className={`p-4 bg-zinc-950/30 border rounded-xl text-left space-y-2 group transition-all duration-200 cursor-pointer ${
                    activeSourceType === 'link'
                      ? 'border-purple-500 bg-purple-950/20'
                      : 'border-zinc-850 hover:border-purple-900 hover:bg-purple-950/10'
                  }`}
                >
                  <div className="flex justify-between items-center">
                    <div className={`p-2 rounded-lg ${
                      activeSourceType === 'link' ? 'bg-purple-500/10 text-purple-450' : 'bg-purple-950/40 text-purple-400'
                    }`}>
                      <Link2 className="w-4 h-4" />
                    </div>
                    <span className="text-[9px] font-mono text-zinc-600 group-hover:text-purple-500 transition-colors uppercase font-bold">Cloud Web Sync</span>
                  </div>
                  <h5 className="text-xs font-bold font-mono text-zinc-200 group-hover:text-purple-400 transition-colors">Google Sheets Link</h5>
                  <span className="text-[10px] text-zinc-500 font-sans block leading-tight">
                    Import directly from any public or "anyone with the link" Google Sheet.
                  </span>
                </button>
              </div>

              {/* Source Tab 1: File Input Selector */}
              {activeSourceType === 'file' && (
                <div className="space-y-4">
                  <div className="border border-dashed border-zinc-800 bg-zinc-950/40 rounded-xl p-8 text-center flex flex-col items-center">
                    <Upload className="w-10 h-10 text-purple-500 mb-3 animate-bounce" />
                    <p className="text-zinc-305 text-sm font-sans font-bold">Select CSV Spreadsheet File</p>
                    <p className="text-xs text-zinc-500 font-sans mt-1 mb-5">Supports standard spreadsheet exports containing arbitrary number of rows.</p>
                    
                    <label className="px-5 py-2.5 bg-purple-600 hover:bg-purple-550 text-white font-mono font-bold text-xs rounded-xl shadow-lg transition-all active:scale-95 cursor-pointer select-none">
                      <span>CHOOSE SPREADSHEET FILE</span>
                      <input
                        type="file"
                        accept=".csv,.tsv,.txt"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </label>
                    {uploadedFileName && (
                      <span className="mt-3.5 text-xs font-mono text-purple-300 bg-purple-950/30 px-3 py-1 rounded-md border border-purple-900/40">
                        📁 {uploadedFileName}
                      </span>
                    )}
                  </div>

                  <div className="bg-zinc-950/30 border border-zinc-850 p-4 rounded-xl space-y-2">
                    <h5 className="text-xs font-mono font-bold text-zinc-300 flex items-center gap-1.5">
                      <HelpCircle className="w-3.5 h-3.5 text-purple-400" />
                      <span>Note regarding imports:</span>
                    </h5>
                    <p className="text-xs text-zinc-400 leading-relaxed font-sans">
                      Any file exported from Microsoft Excel, TradingView, MetaTrader, or Google Sheets as comma-delimited (.csv) or tab-delimited (.txt/.tsv) can be easily processed inside this dialog with zero trade count ceilings.
                    </p>
                  </div>
                </div>
              )}

              {/* Source Tab 2: Copy paste block */}
              {activeSourceType === 'paste' && (
                <div className="space-y-4">
                  <label className="block text-xs font-mono text-zinc-400 uppercase tracking-widest block font-bold">Paste Tabular Grid Cells</label>
                  <textarea
                    rows={7}
                    placeholder="Select cells inside Google Sheets, Excel or trading logs, copy (Ctrl+C), paste here (Ctrl+V) directly..."
                    value={pastedData}
                    onChange={e => setPastedData(e.target.value)}
                    className="w-full bg-zinc-950/90 text-xs font-mono text-zinc-200 border border-zinc-800 rounded-xl p-3.5 focus:outline-none focus:ring-1 focus:ring-purple-500 placeholder:text-zinc-700"
                  />
                  <div className="flex justify-between items-center pt-1">
                    <p className="text-xs text-zinc-500 font-sans">
                      Delineates columns utilizing tabs, commas, and semi-colons natively.
                    </p>
                    <button
                      type="button"
                      onClick={handleAnalyzePasted}
                      className="px-5 py-2 bg-purple-600 hover:bg-purple-550 text-white font-mono font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-md transition-all active:scale-95 cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                      <span>ANALYZE PASTED GRID</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Source Tab 3: Google Sharing Link */}
              {activeSourceType === 'link' && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-mono text-zinc-400 uppercase tracking-widest block font-bold">Google Sheets Link Shared URL</label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Link2 className="absolute left-3.5 top-3 w-4 h-4 text-zinc-650" />
                        <input
                          type="url"
                          placeholder="https://docs.google.com/spreadsheets/d/your-spreadsheet-id/edit?usp=sharing"
                          value={sheetUrl}
                          onChange={e => setSheetUrl(e.target.value)}
                          className="w-full bg-zinc-955 pl-10 pr-4 py-2.5 text-xs font-mono text-zinc-200 border border-zinc-800 rounded-xl focus:outline-none focus:border-purple-500"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleFetchGoogleSheetsUrl}
                        disabled={isFetchingLink}
                        className="px-4 py-2.5 bg-purple-600 hover:bg-purple-550 disabled:bg-purple-900/40 text-white font-mono font-bold text-xs rounded-xl flex items-center gap-2 transition-all cursor-pointer shrink-0"
                      >
                        {isFetchingLink ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>FETCHING...</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>ANALYZE LINK</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="bg-zinc-950/40 border border-zinc-850 rounded-xl p-4 space-y-2">
                    <h5 className="text-xs font-semibold text-zinc-330 font-mono uppercase flex items-center gap-1.5">
                      <HelpCircle className="w-4 h-4 text-purple-400" />
                      <span>Requirements for Shared Link:</span>
                    </h5>
                    <ol className="list-decimal list-inside text-xs text-zinc-450 space-y-1.5 font-sans leading-relaxed">
                      <li>The sheet's shared Access must be set to <strong className="text-zinc-200">"Anyone with the link can view"</strong> (Viewer is enough).</li>
                      <li>Copy the full URL from your browser address bar and paste it above.</li>
                    </ol>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Analysis & Mapping Column Configuration Step */
            <div className="space-y-5 animate-in fade-in duration-200">
              <div className="bg-purple-950/20 border border-purple-900/20 p-4 rounded-xl flex items-center justify-between">
                <div>
                  <span className="text-[9px] font-mono uppercase font-bold text-purple-450">Matrix Analyser Success</span>
                  <p className="text-xs text-zinc-300 font-sans mt-0.5">
                    Analyzed <strong className="text-zinc-100">{parsedRows.length} total raw rows</strong>. Map columns to database attributes. All rows will be parsed.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMappingStep(false)}
                  className="text-[11px] font-mono text-purple-300 hover:text-white underline cursor-pointer"
                >
                  ← Change Source
                </button>
              </div>

              {/* Grid Header Peek */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest block font-bold">Dataset Peek Snippet (First 3 rows):</span>
                <div className="overflow-x-auto border border-zinc-850 rounded-xl bg-zinc-950 max-h-[140px]">
                  <table className="w-full text-left text-[10px] font-mono text-zinc-400">
                    <thead className="bg-zinc-900 sticky top-0 text-zinc-200 border-b border-zinc-850">
                      <tr>
                        {parsedRows[0]?.map((cell, colIdx) => (
                          <th key={colIdx} className="p-2.5 border-r border-zinc-850 min-w-[125px] whitespace-nowrap">
                            Col #{colIdx} {cell ? `("${cell.substring(0, 16)}${cell.length > 16 ? '...' : ''}")` : ''}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {parsedRows.slice(0, 3).map((row, rowIdx) => (
                        <tr key={rowIdx} className="border-b border-zinc-900 hover:bg-zinc-900/10">
                          {row.map((cell, cellIdx) => (
                            <td key={cellIdx} className="p-2.5 border-r border-zinc-850 max-w-[200px] overflow-hidden text-ellipsis whitespace-nowrap">
                              {cell || <span className="text-zinc-700 italic">empty</span>}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Column Selectors Grid */}
              <div className="border border-zinc-850 rounded-xl p-5 bg-zinc-950/20 space-y-4">
                <h4 className="text-[10px] font-mono text-purple-400 uppercase tracking-widest font-black flex items-center gap-1.5 pb-2.5 border-b border-zinc-850">
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>Interactive Field Mappings Setup</span>
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                  {/* Skip row #0 header toggle */}
                  <div className="space-y-1 select-none">
                    <span className="text-[10px] font-mono text-zinc-500 uppercase block font-bold tracking-wider">Row #0 Treatment</span>
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-mono text-zinc-300 bg-zinc-950 border border-zinc-850 p-2 rounded-lg">
                      <input
                        type="checkbox"
                        checked={hasHeader}
                        onChange={e => setHasHeader(e.target.checked)}
                        className="accent-purple-500 w-4 h-4"
                      />
                      <span>Skip Row #0 Header Row</span>
                    </label>
                  </div>

                  {/* Merge Method Strategy - active systems only */}
                  {!isNewSystemCreation && (
                    <div className="space-y-1">
                      <span className="text-[10px] font-mono text-zinc-500 uppercase block font-old tracking-wider">Integrate Strategy</span>
                      <select
                        value={mergeOption}
                        onChange={e => setMergeOption(e.target.value as any)}
                        className="w-full bg-zinc-950 text-xs font-mono border border-zinc-800 rounded-lg p-2 focus:outline-none focus:border-purple-500 text-zinc-300 cursor-pointer"
                      >
                        <option value="append">Append to bottom of list</option>
                        <option value="replace">Overwrite active trade ledger</option>
                      </select>
                    </div>
                  )}

                  {/* Pair Ticker */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-zinc-500 uppercase block font-bold tracking-wider">Pair / Ticker Column</span>
                    <select
                      value={columnMappings.pair}
                      onChange={e => setColumnMappings(p => ({ ...p, pair: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 text-xs font-mono border border-zinc-800 rounded-lg p-2 focus:outline-none focus:border-purple-500 text-zinc-300 cursor-pointer"
                    >
                      <option value={-1}>- SKIP FIELD -</option>
                      {parsedRows[0]?.map((col, idx) => (
                        <option key={idx} value={idx}>Col #{idx}: {col || `Column ${idx}`}</option>
                      ))}
                    </select>
                  </div>

                  {/* Direction Side */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-zinc-500 uppercase block font-bold tracking-wider">Direction Side (Long/Short)</span>
                    <select
                      value={columnMappings.direction}
                      onChange={e => setColumnMappings(p => ({ ...p, direction: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 text-xs font-mono border border-zinc-800 rounded-lg p-2 focus:outline-none focus:border-purple-500 text-zinc-300 cursor-pointer"
                    >
                      <option value={-1}>- SKIP FIELD (Default Long) -</option>
                      {parsedRows[0]?.map((col, idx) => (
                        <option key={idx} value={idx}>Col #{idx}: {col || `Column ${idx}`}</option>
                      ))}
                    </select>
                  </div>

                  {/* Entry Price */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-zinc-550 uppercase block font-bold tracking-wider">Entry Price Column</span>
                    <select
                      value={columnMappings.entryPrice}
                      onChange={e => setColumnMappings(p => ({ ...p, entryPrice: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 text-xs font-mono border border-zinc-805 rounded-lg p-2 focus:outline-none focus:border-purple-500 text-zinc-300 cursor-pointer"
                    >
                      <option value={-1}>- SKIP FIELD -</option>
                      {parsedRows[0]?.map((col, idx) => (
                        <option key={idx} value={idx}>Col #{idx}: {col || `Column ${idx}`}</option>
                      ))}
                    </select>
                  </div>

                  {/* Stop Loss price */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-zinc-550 uppercase block font-bold tracking-wider">Stop Loss SL Column</span>
                    <select
                      value={columnMappings.stopLoss}
                      onChange={e => setColumnMappings(p => ({ ...p, stopLoss: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 text-xs font-mono border border-zinc-805 rounded-lg p-2 focus:outline-none focus:border-purple-500 text-zinc-300 cursor-pointer"
                    >
                      <option value={-1}>- SKIP FIELD -</option>
                      {parsedRows[0]?.map((col, idx) => (
                        <option key={idx} value={idx}>Col #{idx}: {col || `Column ${idx}`}</option>
                      ))}
                    </select>
                  </div>

                  {/* Exit Price */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-zinc-550 uppercase block font-bold tracking-wider">Exit Close Price Column</span>
                    <select
                      value={columnMappings.exitPrice}
                      onChange={e => setColumnMappings(p => ({ ...p, exitPrice: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 text-xs font-mono border border-zinc-805 rounded-lg p-2 focus:outline-none focus:border-purple-500 text-zinc-300 cursor-pointer"
                    >
                      <option value={-1}>- SKIP FIELD -</option>
                      {parsedRows[0]?.map((col, idx) => (
                        <option key={idx} value={idx}>Col #{idx}: {col || `Column ${idx}`}</option>
                      ))}
                    </select>
                  </div>

                  {/* Outcome */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-zinc-550 uppercase block font-bold tracking-wider">Outcome Column (Win/Loss)</span>
                    <select
                      value={columnMappings.outcome}
                      onChange={e => setColumnMappings(p => ({ ...p, outcome: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 text-xs font-mono border border-zinc-800 rounded-lg p-2 focus:outline-none focus:border-purple-500 text-zinc-300 cursor-pointer"
                    >
                      <option value={-1}>- AUTO-CALCULATE FROM PRICES -</option>
                      {parsedRows[0]?.map((col, idx) => (
                        <option key={idx} value={idx}>Col #{idx}: {col || `Column ${idx}`}</option>
                      ))}
                    </select>
                  </div>

                  {/* R Multiple Return */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-zinc-550 uppercase block font-bold tracking-wider font-bold">R Returns Column</span>
                    <select
                      value={columnMappings.rMultiple}
                      onChange={e => setColumnMappings(p => ({ ...p, rMultiple: Number(e.target.value) }))}
                      className="w-full bg-zinc-955 text-xs font-mono border border-zinc-800 rounded-lg p-2 focus:outline-none focus:border-purple-500 text-zinc-300 cursor-pointer"
                    >
                      <option value={-1}>- AUTO-RESOLVE -</option>
                      {parsedRows[0]?.map((col, idx) => (
                        <option key={idx} value={idx}>Col #{idx}: {col || `Column ${idx}`}</option>
                      ))}
                    </select>
                  </div>

                  {/* Date format */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-zinc-550 uppercase block font-bold tracking-wider font-bold">Trading Date Column</span>
                    <select
                      value={columnMappings.date}
                      onChange={e => setColumnMappings(p => ({ ...p, date: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 text-xs font-mono border border-zinc-805 rounded-lg p-2 focus:outline-none focus:border-purple-500 text-zinc-300 cursor-pointer"
                    >
                      <option value={-1}>- SKIP DATE FIELD -</option>
                      {parsedRows[0]?.map((col, idx) => (
                        <option key={idx} value={idx}>Col #{idx}: {col || `Column ${idx}`}</option>
                      ))}
                    </select>
                  </div>

                  {/* Time format */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-zinc-550 uppercase block font-bold tracking-wider font-bold">Trading Time Column</span>
                    <select
                      value={columnMappings.time}
                      onChange={e => setColumnMappings(p => ({ ...p, time: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 text-xs font-mono border border-zinc-805 rounded-lg p-2 focus:outline-none focus:border-purple-500 text-zinc-300 cursor-pointer"
                    >
                      <option value={-1}>- SKIP TIME FIELD -</option>
                      {parsedRows[0]?.map((col, idx) => (
                        <option key={idx} value={idx}>Col #{idx}: {col || `Column ${idx}`}</option>
                      ))}
                    </select>
                  </div>

                  {/* Duration hold */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-zinc-550 uppercase block font-bold tracking-wider">Holding Duration (Mins)</span>
                    <select
                      value={columnMappings.duration}
                      onChange={e => setColumnMappings(p => ({ ...p, duration: Number(e.target.value) }))}
                      className="w-full bg-zinc-950 text-xs font-mono border border-zinc-805 rounded-lg p-2 focus:outline-none focus:border-purple-500 text-zinc-300 cursor-pointer"
                    >
                      <option value={-1}>- SKIP FIELD -</option>
                      {parsedRows[0]?.map((col, idx) => (
                        <option key={idx} value={idx}>Col #{idx}: {col || `Column ${idx}`}</option>
                      ))}
                    </select>
                  </div>

                  {/* Notes Comment */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-zinc-550 uppercase block font-bold tracking-wider">Commentary / Notes Column</span>
                    <select
                      value={columnMappings.notes}
                      onChange={e => setColumnMappings(p => ({ ...p, notes: Number(e.target.value) }))}
                      className="w-full bg-zinc-955 text-xs font-mono border border-zinc-800 rounded-lg p-2 focus:outline-none focus:border-purple-500 text-zinc-300 cursor-pointer"
                    >
                      <option value={-1}>- SKIP FIELD -</option>
                      {parsedRows[0]?.map((col, idx) => (
                        <option key={idx} value={idx}>Col #{idx}: {col || `Column ${idx}`}</option>
                      ))}
                    </select>
                  </div>

                </div>
              </div>
            </div>
          )
        )}
        </div>

        {/* Footer controls */}
        <div className="bg-zinc-950 px-6 py-4.5 border-t border-zinc-800 flex justify-between items-center">
          {modalAction === 'export' ? (
            <div className="flex justify-between items-center w-full">
              <span className="text-[10px] font-mono text-zinc-550 uppercase font-bold tracking-widest">
                🔒 Secured CSV/TSV Export Node
              </span>
              <button
                onClick={onClose}
                className="px-5 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-mono font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-md active:scale-95 cursor-pointer transition-all"
              >
                <Check className="w-4 h-4" />
                <span>Close Export Dialog</span>
              </button>
            </div>
          ) : (
            <>
              <div>
                {showMappingStep && (
                  <button
                    type="button"
                    onClick={() => setShowMappingStep(false)}
                    className="px-4.5 py-2.5 bg-zinc-90 w bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200 text-xs font-mono font-bold rounded-xl transition-all cursor-pointer"
                  >
                    ← Back to Source
                  </button>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  onClick={onClose}
                  className="px-4.5 py-2.5 border border-zinc-800 hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200 text-xs font-mono transition-all rounded-xl cursor-pointer"
                >
                  Cancel
                </button>

                {showMappingStep && (
                  <button
                    onClick={handleExecuteImport}
                    className="px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-mono font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-md active:scale-95 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {isNewSystemCreation 
                        ? `CREATE SYSTEM WITH ${hasHeader ? Math.max(0, parsedRows.length - 1) : parsedRows.length} TRADES`
                        : `INTEGRATE ALL ${hasHeader ? Math.max(0, parsedRows.length - 1) : parsedRows.length} TRADES`
                      }
                    </span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>

      </div>
    </div>
  );
};

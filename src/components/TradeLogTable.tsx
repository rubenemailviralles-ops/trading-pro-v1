import { ModalPortal } from './ModalPortal';
import { useMediaQuery } from '../hooks/useMediaQuery';
import React, { useState, useMemo } from 'react';
import { BacktestTrade } from '../types';
import { BacktestNote } from './BacktestNote';
import { Pager, usePages } from './Pager';
import { useQuickTags } from '../hooks/useQuickTags';
import { 
  Plus, 
  Trash2, 
  HelpCircle, 
  Filter, 
  Tag, 
  Zap, 
  FileSpreadsheet, 
  ClipboardPaste, 
  Link2, 
  Check, 
  AlertCircle, 
  RefreshCw, 
  ArrowRight, 
  Download, 
  ChevronDown,
  Eye 
} from 'lucide-react';

const ImportSpreadsheetModal = React.lazy(() => import('./ImportSpreadsheetModal').then(m => ({ default: m.ImportSpreadsheetModal })));

// Help parsing spreadsheet tabular data (TSV from Excel/Sheets pasting, or standard CSV)
function parseSpreadsheetText(text: string): string[][] {
  const lines = text.split(/\r?\n/);
  return lines
    .map(line => {
      // If it's TSV (standard copy-paste tabs), split by tab.
      if (line.includes('\t')) {
        return line.split('\t');
      } else {
        // Simple CSV parse with optional double quotes handling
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
    .map(row => row.map(cell => cell.replace(/^"(.*)"$/, '$1').trim())) // Strip outer quotes
    .filter(row => row.length > 0 && row.some(cell => cell.length > 0));
}

// Auto detection for headers mapping
const detectMappings = (headers: string[]): Record<string, number> => {
  const mappings: Record<string, number> = {};
  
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
    } else if (clean === 'r' || clean.includes('r-multiple') || clean.includes('rmultiple') || clean.includes('r multiple') || clean.includes('r ratio') || clean.includes('multiple')) {
      mappings['rMultiple'] = index;
    } else if (clean.includes('date') || clean.includes('day') || clean.includes('created')) {
      mappings['date'] = index;
    } else if (clean.includes('time') || clean.includes('hour')) {
      mappings['time'] = index;
    } else if (clean.includes('duration') || clean.includes('hold') || clean.includes('time held') || clean.includes('mins')) {
      mappings['duration'] = index;
    } else if (clean.includes('note') || clean.includes('comment') || clean.includes('journal') || clean.includes('desc')) {
      mappings['notes'] = index;
    }
  });
  
  return mappings;
};

// Parse Direction values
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

// Parse Win/Loss Outcome values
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

// Each row holds a dozen inputs, so drawing hundreds at once makes the page slow
const TRADES_PER_PAGE = 25;

interface TradeLogTableProps {
  trades: BacktestTrade[];
  onUpdateTrades: (updatedTrades: BacktestTrade[]) => void;
  systemName?: string;
}

export const TradeLogTable: React.FC<TradeLogTableProps> = ({ trades, onUpdateTrades, systemName }) => {
  // Only one of the two trade views is built, because each row holds a dozen inputs
  const showsTable = useMediaQuery('(min-width: 768px)');
  const { quickTags, addQuickTag, removeQuickTag } = useQuickTags();
  const [showAddPopup, setShowAddPopup] = useState(false);
  const [selectedRowIndex, setSelectedRowIndex] = useState<number | null>(null);
  const [confirmClearActive, setConfirmClearActive] = useState(false);
  const [isLogMinimized, setIsLogMinimized] = useState<boolean>(false);

  // Custom tags state and tag filter lists
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [isTagsPopupOpen, setIsTagsPopupOpen] = useState(false);
  const [rowTagInputs, setRowTagInputs] = useState<Record<string, string>>({});

  const [showImportModal, setShowImportModal] = useState(false);

  // Read-only dummies to safely compile dead inline drawer code (never run)
  const showImporter = false;
  const importerTab = 'paste';
  const sheetUrl = '';
  const pastedData = '';
  const parseError: string | null = null;
  const parsedRows: string[][] = [[]];
  const hasHeader = true;
  const isFetchingSheet = false;
  const showMappingStep = false;
  const overwriteOption = 'append';
  const columnMappings = { pair: -1, direction: -1, entryPrice: -1, stopLoss: -1, exitPrice: -1, outcome: -1, rMultiple: -1, date: -1, time: -1, duration: -1, notes: -1 };
  const handleAnalyzeGoogleSheetUrl = () => {};
  const handleAnalyzePasted = () => {};
  const handleExecuteImport = () => {};

  // Compute all unique tags across the systems trades
  const allUniqueTags = useMemo(() => {
    const uniq = new Set<string>();
    trades.forEach(t => {
      if (t.tags && Array.isArray(t.tags)) {
        t.tags.forEach(tag => {
          if (tag && tag.trim()) {
            uniq.add(tag.trim());
          }
        });
      }
    });
    return Array.from(uniq).sort();
  }, [trades]);

  // Filters trades dynamically based on currently selected tag filter badges (must match all active filters)
  const filteredTrades = useMemo(() => {
    let result = trades;

    if (selectedTags.length > 0) {
      result = result.filter(t => {
        if (!t.tags || !Array.isArray(t.tags)) return false;
        return selectedTags.every(tag => t.tags?.includes(tag));
      });
    }

    return result;
  }, [trades, selectedTags]);
  const pages = usePages<BacktestTrade>(filteredTrades, TRADES_PER_PAGE);

  const addTagToTrade = (tradeId: string, tagString: string) => {
    const trimmed = tagString.trim();
    if (!trimmed) return;

    // Split by comma in case of multiple inputs in one go
    const newTags = trimmed.split(',').map(s => s.trim()).filter(s => s.length > 0);
    if (newTags.length === 0) return;

    const originalIndex = trades.findIndex(t => t.id === tradeId);
    if (originalIndex === -1) return;

    const updated = [...trades];
    const targetRow = { ...updated[originalIndex] };
    const currentTags = targetRow.tags || [];

    const combined = Array.from(new Set([...currentTags, ...newTags]));
    targetRow.tags = combined;
    updated[originalIndex] = targetRow;

    onUpdateTrades(updated);
  };

  const removeTagFromTrade = (tradeId: string, tagToRemove: string) => {
    const originalIndex = trades.findIndex(t => t.id === tradeId);
    if (originalIndex === -1) return;

    const updated = [...trades];
    const targetRow = { ...updated[originalIndex] };
    targetRow.tags = (targetRow.tags || []).filter(t => t !== tagToRemove);

    updated[originalIndex] = targetRow;
    onUpdateTrades(updated);
  };

  // Quick preset handles
  const addRows = (count: number) => {
    const currentLength = trades.length;
    const newTrades: BacktestTrade[] = [...trades];
    // Find first existing pair to auto-fill for nice user inheritance
    const firstPair = trades.find(t => t.pair)?.pair || '';

    for (let i = 1; i <= count; i++) {
      const nextNum = currentLength + i;
      newTrades.push({
        id: `bt-trade-${Math.random().toString(36).substr(2, 9)}`,
        tradeNumber: nextNum,
        pair: firstPair,
        direction: 'long',
        entryPrice: '',
        stopLoss: '',
        exitPrice: '',
        outcome: '', // completely empty by default
        rMultiple: '',  // completely empty by default
        notes: '',
        date: '',
        duration: ''
      });
    }
    onUpdateTrades(newTrades);
    // The new rows go to the end, so show the first of them
    setSelectedTags([]);
    pages.setPage(Math.floor(currentLength / TRADES_PER_PAGE));
    setShowAddPopup(false);
  };

  // Change specific field for a trade
  const handleFieldChange = (index: number, field: keyof BacktestTrade, value: any) => {
    const updated = [...trades];
    const targetRow = { ...updated[index] };

    if (field === 'pair') {
      const pairValue = value;
      const oldPair = targetRow.pair || '';
      targetRow.pair = pairValue;
      updated[index] = targetRow;

      // propagate to any backtest trades that have empty pair or matching old pair
      for (let i = 0; i < updated.length; i++) {
        if (i !== index) {
          const currentPair = updated[i].pair || '';
          if (!currentPair || currentPair === oldPair) {
            updated[i] = {
              ...updated[i],
              pair: pairValue
            };
          }
        }
      }
    } else {
      // General field update
      if (field === 'entryPrice' || field === 'stopLoss' || field === 'exitPrice') {
        const val = value === '' ? '' : parseFloat(value);
        (targetRow as any)[field] = isNaN(val as number) ? '' : val;

        // Auto classify direction based on stop loss vs entry price
        if (targetRow.entryPrice !== '' && targetRow.entryPrice !== undefined && 
            targetRow.stopLoss !== '' && targetRow.stopLoss !== undefined) {
          const entryVal = parseFloat(targetRow.entryPrice as string);
          const stopVal = parseFloat(targetRow.stopLoss as string);
          if (!isNaN(entryVal) && !isNaN(stopVal)) {
            if (stopVal > entryVal) {
              targetRow.direction = 'short';
            } else if (stopVal < entryVal) {
              targetRow.direction = 'long';
            }
          }
        }
      } else if (field === 'direction') {
        targetRow.direction = value;
      } else if (field === 'outcome') {
        targetRow.outcome = value as 'win' | 'loss' | 'breakeven' | '';
        // If outcome is set manually and we don't have entry/exit, default rMultiple
        if (targetRow.entryPrice === '' || targetRow.exitPrice === '') {
          targetRow.rMultiple = value === 'win' ? 2.0 : value === 'breakeven' ? 0.0 : value === 'loss' ? -1.0 : '';
        }
      } else if (field === 'rMultiple') {
        if (value === '') {
          targetRow.rMultiple = '';
        } else {
          const numVal = parseFloat(value);
          targetRow.rMultiple = isNaN(numVal) ? '' : numVal;
        }
      } else {
        (targetRow as any)[field] = value;
      }

      // Automatically calculate outcome and R-multiple if entry & exit prices are defined
      const entry = targetRow.entryPrice;
      const stop = targetRow.stopLoss;
      const exit = targetRow.exitPrice;
      const dir = targetRow.direction || 'long';

      if (entry !== '' && entry !== undefined && exit !== '' && exit !== undefined) {
        const entryP = parseFloat(entry as any);
        const exitP = parseFloat(exit as any);

        if (!isNaN(entryP) && !isNaN(exitP)) {
          // Calculate outcome
          if (exitP === entryP) {
            targetRow.outcome = 'breakeven';
          } else if (dir === 'long') {
            targetRow.outcome = exitP > entryP ? 'win' : 'loss';
          } else {
            targetRow.outcome = exitP < entryP ? 'win' : 'loss';
          }

          // Calculate R Multiple if Stop Loss is specified
          if (stop !== '' && stop !== undefined) {
            const stopP = parseFloat(stop as any);
            if (!isNaN(stopP)) {
              if (dir === 'long') {
                const risk = entryP - stopP;
                if (risk > 0) {
                  targetRow.rMultiple = Number(((exitP - entryP) / risk).toFixed(2));
                } else {
                  targetRow.rMultiple = '';
                }
              } else {
                const risk = stopP - entryP;
                if (risk > 0) {
                  targetRow.rMultiple = Number(((entryP - exitP) / risk).toFixed(2));
                } else {
                  targetRow.rMultiple = '';
                }
              }
            }
          } else {
            // Default R-multiple if stop loss is blank but entry/exit exist
            if (targetRow.outcome === 'win') targetRow.rMultiple = 2.0;
            else if (targetRow.outcome === 'loss') targetRow.rMultiple = -1.0;
            else if (targetRow.outcome === 'breakeven') targetRow.rMultiple = 0.0;
          }
        }
      }

      updated[index] = targetRow;
    }

    onUpdateTrades(updated);
  };

  const removeRow = (index: number) => {
    const updated = trades.filter((_, idx) => idx !== index);
    // Relabel surviving trade numbers in order to keep them tidy
    const reordered = updated.map((trade, idx) => ({
      ...trade,
      tradeNumber: idx + 1
    }));
    onUpdateTrades(reordered);
  };

  const handleClearAll = () => {
    if (confirmClearActive) {
      onUpdateTrades([]);
      setConfirmClearActive(false);
    } else {
      setConfirmClearActive(true);
      setTimeout(() => setConfirmClearActive(false), 4000);
    }
  };

  return (
    <div className="bg-zinc-900 border border-zinc-850 rounded-xl p-5 shadow-sm">
      <div className="flex flex-col @xl:flex-row @xl:justify-between @xl:items-center gap-3 mb-4">
        <div>
          <div 
            className="flex items-center gap-2 cursor-pointer select-none group/title"
            onClick={() => setIsLogMinimized(!isLogMinimized)}
          >
            <button
              type="button"
              className="p-1 hover:bg-zinc-805 rounded text-zinc-400 group-hover/title:text-white transition-all cursor-pointer flex items-center justify-center mr-0.5"
              title={isLogMinimized ? "Expand Worksheet" : "Minimize Worksheet"}
            >
              <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 ${isLogMinimized ? '-rotate-90 text-zinc-500' : 'text-zinc-400'}`} />
            </button>
            <h4 className="text-zinc-200 text-sm font-semibold tracking-tight font-sans group-hover/title:text-white transition-colors">
              Backtest trades
            </h4>
          </div>
          <p className="text-xs text-zinc-500 font-sans mt-0.5 pl-7">Change any field. The result fills in from your prices.</p>
        </div>

        {!isLogMinimized && (
          <div className="flex flex-wrap items-center gap-2">
            {/* Spreadsheet Importer/Exporter Button Toggle */}
            <button
            onClick={() => setShowImportModal(true)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono transition-all duration-200 cursor-pointer select-none border-zinc-805 bg-purple-950/10 text-purple-400 hover:border-purple-800 hover:bg-purple-950/20`}
            title="Import or Export trading logs"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Import/Export</span>
          </button>

          {trades.length > 0 && (
            <button
              onClick={handleClearAll}
              className={`px-3 py-1.5 rounded-lg border text-xs font-mono transition-all duration-200 cursor-pointer ${
                confirmClearActive
                  ? 'border-rose-600 bg-rose-650 text-white font-bold animate-pulse'
                  : 'border-rose-950/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
              }`}
            >
              {confirmClearActive ? 'Confirm Clear?' : 'Clear All'}
            </button>
          )}

          {/* Plus Button with Easy Row Add Popup */}
          <div className="relative">
            <button
              id="expand-plus-btn"
              onClick={() => setShowAddPopup(!showAddPopup)}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-950 font-semibold text-xs font-mono transition-all shadow-md active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Rows</span>
            </button>

            {/* popup modal asks 5, 10, 25 or 100 rows */}
            {showAddPopup && (
              <div className="absolute right-0 mt-2 w-48 rounded-xl bg-zinc-950 border border-zinc-800 p-3 shadow-xl z-20 animate-in fade-in slide-in-from-top-2 duration-150">
                <p className="text-[10px] uppercase font-bold tracking-wider font-mono text-zinc-405 mb-2">Add How Many Rows?</p>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => addRows(5)}
                    className="py-1.5 px-2 bg-zinc-900 border border-zinc-805 hover:border-zinc-500 text-xs font-mono rounded-lg hover:bg-zinc-800 text-zinc-200 transition-all text-center cursor-pointer"
                  >
                    +5 Rows
                  </button>
                  <button
                    onClick={() => addRows(10)}
                    className="py-1.5 px-2 bg-zinc-900 border border-zinc-805 hover:border-zinc-500 text-xs font-mono rounded-lg hover:bg-zinc-800 text-zinc-200 transition-all text-center cursor-pointer"
                  >
                    +10 Rows
                  </button>
                  <button
                    onClick={() => addRows(25)}
                    className="py-1.5 px-2 bg-zinc-900 border border-zinc-805 hover:border-zinc-500 text-xs font-mono rounded-lg hover:bg-zinc-800 text-zinc-200 transition-all text-center cursor-pointer"
                  >
                    +25 Rows
                  </button>
                  <button
                    onClick={() => addRows(100)}
                    className="py-1.5 px-2 bg-zinc-900 border border-zinc-805 hover:border-zinc-500 text-xs font-mono rounded-lg hover:bg-zinc-805 text-zinc-200 transition-all text-center cursor-pointer"
                  >
                    +100 Rows
                  </button>
                </div>
                <div className="mt-2.5 pt-2 border-t border-zinc-900 flex justify-end">
                  <button 
                    onClick={() => setShowAddPopup(false)} 
                    className="text-[10px] text-zinc-500 hover:text-zinc-400 font-mono cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        )}
      </div>

      {isLogMinimized ? (
        <div 
          className="py-1 text-center text-zinc-550 hover:text-zinc-350 transition-colors font-mono text-[10.5px] cursor-pointer"
          onClick={() => setIsLogMinimized(false)}
        >
          Show trades
        </div>
      ) : (
        <>
          {/* Spreadsheet Importer Drawer */}
      {showImportModal && (
        <React.Suspense fallback={null}>
        <ImportSpreadsheetModal
          onClose={() => setShowImportModal(false)}
          targetSystem={{ name: systemName || 'Active System' } as any}
          onUpdateExistingTrades={onUpdateTrades}
          existingTrades={trades}
        />
        </React.Suspense>
      )}

      {showImporter && (
        <div />
      )}
      {/* Commented out rest of old drawer: */}

      {allUniqueTags.length > 0 && (
        <div className="mb-4 bg-zinc-950/40 border border-zinc-850/80 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-left">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Filter className="w-3.5 h-3.5 text-zinc-400" />
            <span className="text-[10px] font-mono font-bold text-zinc-300 uppercase tracking-wider">
              Filter trades by tags:
            </span>
            {selectedTags.length > 0 && (
              <span className="bg-purple-950 text-purple-300 border border-purple-900 text-[8.5px] px-2 py-0.5 rounded-full font-mono font-bold leading-none animate-pulse">
                {selectedTags.length} active
              </span>
            )}
          </div>

          <div className="flex items-center flex-wrap gap-2">
            {/* selected badges */}
            {selectedTags.map(tag => (
              <span
                key={`table-select-${tag}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 bg-purple-950/40 border border-purple-900/50 rounded text-[9.5px] text-purple-300 uppercase font-mono font-bold animate-in zoom-in-95 duration-100"
              >
                <span>{tag}</span>
                <button
                  type="button"
                  onClick={() => setSelectedTags(prev => prev.filter(t => t !== tag))}
                  className="text-purple-400 hover:text-purple-200 ml-0.5 cursor-pointer font-bold font-sans text-[10px]"
                >
                  ×
                </button>
              </span>
            ))}

            {/* popup button */}
            <button
              onClick={() => setIsTagsPopupOpen(true)}
              className="px-2.5 py-1 bg-purple-600/10 hover:bg-purple-600/20 text-purple-300 hover:text-purple-250 border border-purple-500/40 hover:border-purple-500/60 rounded-lg text-[10px] font-mono font-bold transition-all cursor-pointer flex items-center gap-1"
            >
              <Tag className="w-2.5 h-2.5 text-purple-400" />
              <span>Select Tags</span>
              <span className="bg-purple-950 text-purple-250 text-[8px] px-1 py-0.2 rounded border border-purple-900">
                {allUniqueTags.length}
              </span>
            </button>

            {selectedTags.length > 0 && (
              <button
                onClick={() => setSelectedTags([])}
                className="text-[9.5px] font-mono uppercase bg-rose-955/15 text-rose-400 hover:text-rose-355 border border-rose-900/30 px-2 py-1 rounded transition-colors cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {/* Save space pop-up modal overlay for selecting log table tags */}
      {isTagsPopupOpen && (
        <ModalPortal><div className="fixed inset-0 bg-black/85 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-zinc-900 border border-zinc-805 rounded-2xl w-full max-w-sm p-5 shadow-2xl relative space-y-4 text-left animate-in zoom-in-95 duration-200 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-zinc-850 pb-2.5">
              <div className="space-y-0.5">
                <h4 className="text-zinc-100 font-bold font-mono text-xs uppercase tracking-wider flex items-center gap-1.5">
                  <Filter className="w-4 h-4 text-purple-400" />
                  <span>Journal Tag Filter</span>
                </h4>
                <p className="text-[10px] text-zinc-500 font-sans">
                  Choose specific tags to locate individual test setups or log categories.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsTagsPopupOpen(false)}
                className="text-zinc-400 hover:text-zinc-200 font-mono text-[10.5px] bg-zinc-950 px-2.5 py-1 border border-zinc-850 rounded hover:bg-zinc-900 transition-all cursor-pointer leading-none"
              >
                Close
              </button>
            </div>

            <div className="flex-grow overflow-y-auto pr-1 py-1 space-y-1.5 max-h-[350px]">
              <div className="grid grid-cols-1 gap-1.5">
                {allUniqueTags.map(tag => {
                  const isSelected = selectedTags.includes(tag);
                  const tagTradeCount = trades.filter(t => t.tags?.includes(tag)).length;

                  return (
                    <button
                      type="button"
                      key={`table-popup-tag-${tag}`}
                      onClick={() => {
                        if (isSelected) {
                          setSelectedTags(prev => prev.filter(t => t !== tag));
                        } else {
                          setSelectedTags(prev => [...prev, tag]);
                        }
                      }}
                      className={`w-full p-2.5 font-mono text-[10.5px] rounded-xl border transition-all cursor-pointer flex items-center justify-between font-bold uppercase ${
                        isSelected
                          ? 'bg-purple-650/15 text-purple-350 border-purple-550/40 shadow-sm'
                          : 'bg-zinc-950/40 border-zinc-855 text-zinc-400 hover:border-zinc-750 hover:text-zinc-200'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[10px] leading-tight ${
                          isSelected ? 'bg-purple-600 border-purple-500 text-white' : 'border-zinc-750 bg-zinc-950'
                        }`}>
                          {isSelected && '✓'}
                        </div>
                        <span>{tag}</span>
                      </div>
                      <span className={`px-2 py-0.5 text-[9px] font-black rounded font-mono ${
                        isSelected ? 'bg-purple-400/20 text-purple-250 border border-purple-500/20' : 'bg-zinc-950 text-zinc-500 border border-zinc-850'
                      }`}>
                        {tagTradeCount} trades
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-zinc-855 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setSelectedTags([])}
                className="text-[10px] font-mono uppercase bg-rose-955/15 text-rose-400 hover:text-rose-350 border border-rose-900/30 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                disabled={selectedTags.length === 0}
                style={{ opacity: selectedTags.length === 0 ? 0.35 : 1 }}
              >
                Clear Filters
              </button>
              <button
                type="button"
                onClick={() => setIsTagsPopupOpen(false)}
                className="px-4 py-1.5 bg-purple-600 hover:bg-purple-550 text-white rounded-lg font-mono text-[10px] font-bold cursor-pointer"
              >
                Apply ({selectedTags.length})
              </button>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {trades.length === 0 ? (
        <div className="border border-dashed border-zinc-800 bg-zinc-950/20 rounded-xl p-8 text-center flex flex-col items-center">
          <HelpCircle className="w-8 h-8 text-zinc-650 mb-2" />
          <p className="text-zinc-400 text-sm font-sans">No backtest trades yet</p>
          <p className="text-xs text-zinc-600 font-sans mt-1">Add empty rows to type trades in, or import a file.</p>
          <button
            onClick={() => addRows(10)}
            className="mt-4 px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-750 border border-zinc-700 text-xs text-zinc-350 font-mono transition-all cursor-pointer"
          >
            Add 10 rows
          </button>
        </div>
      ) : (
        <>
          {/* Mobile Stacked Card View - Fits everything beautifully with zero horizontal scroll */}
          {filteredTrades.length === 0 ? (
            <div className="border border-dashed border-zinc-805 bg-zinc-950/20 rounded-xl p-8 text-center flex flex-col items-center">
              <Filter className="w-8 h-8 text-zinc-650 mb-2 animate-pulse" />
              <p className="text-zinc-400 text-sm font-sans font-semibold">No trades match</p>
              <p className="text-xs text-zinc-650 font-sans mt-1">Remove a tag to see more trades.</p>
              <button
                onClick={() => {
                  setSelectedTags([]);
                }}
                className="mt-4 px-4 py-1.5 rounded-lg bg-zinc-805 hover:bg-zinc-750 border border-zinc-700 text-xs text-zinc-350 font-mono transition-all cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : !showsTable && (
            <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
              {pages.shown.map((trade) => {
                const idx = trades.findIndex(t => t.id === trade.id);
                if (idx === -1) return null;

                const setRowInputValue = (tradeId: string, val: string) => {
                  setRowTagInputs(prev => ({ ...prev, [tradeId]: val }));
                };

                const isHighVol = trade.tags && Array.isArray(trade.tags) && trade.tags.some(tag => {
                  if (!tag) return false;
                  const clean = tag.trim().toLowerCase();
                  return clean === 'high vol' || clean === 'highvol' || clean === 'high-vol';
                });

                return (
                  <div 
                    key={trade.id} 
                    className={`p-3 rounded-lg border transition-all duration-300 flex flex-col gap-2.5 ${
                      isHighVol
                        ? 'border-amber-500/40 bg-amber-955/10 shadow-[0_0_12px_rgba(245,158,11,0.12)]'
                        : selectedRowIndex === idx ? 'border-zinc-500 bg-zinc-900/20' : 'border-zinc-800/80'
                    }`}
                    onFocus={() => setSelectedRowIndex(idx)}
                    onBlur={() => setSelectedRowIndex(null)}
                  >
                    {/* Header */}
                    <div className="flex justify-between items-center border-b border-zinc-800/80 pb-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-mono font-bold text-zinc-400">Trade #{trade.tradeNumber}</span>
                        {isHighVol && (
                          <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-[9px] font-mono font-bold text-amber-400 animate-pulse">
                            <Zap className="w-2.5 h-2.5 fill-amber-500/10" />
                            <span>HIGH VOL</span>
                          </span>
                        )}
                      </div>
                      <span className="ml-auto mr-3"><BacktestNote trade={trade} onChange={change => onUpdateTrades(trades.map(t => t.id === trade.id ? { ...t, ...change } : t))} /></span>
                      <button
                        type="button"
                        onClick={() => removeRow(idx)}
                        aria-label={`Delete trade ${trade.tradeNumber}`}
                        className="text-zinc-555 hover:text-rose-455 p-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Row 1: Pair & Direction */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-500 mb-0.5">Pair</label>
                        <input
                          type="text"
                          value={trade.pair || ''}
                          placeholder="e.g. BTC"
                          onChange={(e) => handleFieldChange(idx, 'pair', e.target.value.toUpperCase())}
                          className="text-xs font-mono w-full bg-zinc-900 border border-zinc-800 hover:border-zinc-700 rounded px-2 py-1 text-zinc-100 uppercase focus:outline-none focus:border-zinc-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-500 mb-0.5">Direction</label>
                        <select
                          value={trade.direction || 'long'}
                          onChange={(e) => handleFieldChange(idx, 'direction', e.target.value)}
                          className={`text-xs font-mono font-semibold px-2 py-1 rounded w-full border bg-zinc-900 focus:outline-none ${
                            (trade.direction || 'long') === 'long'
                              ? 'border-emerald-900/40 text-emerald-400'
                              : 'border-rose-900/40 text-rose-455'
                          }`}
                        >
                          <option value="long">LONG</option>
                          <option value="short">SHORT</option>
                        </select>
                      </div>
                    </div>

                    {/* Row 2: Entry, Stop, Exit */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-500 mb-0.5">Entry</label>
                        <input
                          type="number"
                          step="any"
                          placeholder="Price"
                          value={trade.entryPrice ?? ''}
                          onChange={(e) => handleFieldChange(idx, 'entryPrice', e.target.value)}
                          className="text-xs font-mono w-full bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-zinc-100 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-500 mb-0.5">Stop Loss</label>
                        <input
                          type="number"
                          step="any"
                          placeholder="Stop"
                          value={trade.stopLoss ?? ''}
                          onChange={(e) => handleFieldChange(idx, 'stopLoss', e.target.value)}
                          className="text-xs font-mono w-full bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-zinc-100 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-500 mb-0.5">Exit</label>
                        <input
                          type="number"
                          step="any"
                          placeholder="Exit"
                          value={trade.exitPrice ?? ''}
                          onChange={(e) => handleFieldChange(idx, 'exitPrice', e.target.value)}
                          className="text-xs font-mono w-full bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-zinc-100 focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Row 3: Outcome, Result R, Date */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-500 mb-0.5">Outcome</label>
                        <select
                          value={trade.outcome}
                          onChange={(e) => handleFieldChange(idx, 'outcome', e.target.value)}
                          className={`text-xs font-mono font-semibold px-1 py-1 rounded w-full border bg-zinc-900 focus:outline-none ${
                            trade.outcome === 'win' 
                              ? 'border-emerald-950 bg-emerald-500/5 text-emerald-400 font-bold' 
                              : trade.outcome === 'loss' 
                              ? 'border-rose-955 bg-rose-500/5 text-rose-455 font-bold' 
                              : trade.outcome === 'breakeven'
                              ? 'border-zinc-800 bg-zinc-500/5 text-zinc-400 font-bold'
                              : 'border-zinc-800 text-zinc-500'
                          }`}
                        >
                          <option value="">- EMPTY -</option>
                          <option value="win">WIN</option>
                          <option value="loss">LOSS</option>
                          <option value="breakeven">BE</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-500 mb-0.5">Total R</label>
                        <input
                          type="text"
                          value={trade.rMultiple}
                          onChange={(e) => handleFieldChange(idx, 'rMultiple', e.target.value)}
                          placeholder="R"
                          className={`text-xs font-mono font-bold w-full bg-zinc-900 border text-zinc-100 rounded px-2 py-1 focus:outline-none ${
                            trade.rMultiple === ''
                              ? 'border-zinc-800 text-zinc-500'
                              : Number(trade.rMultiple) > 0 
                              ? 'border-emerald-950/60 bg-emerald-950/20 text-emerald-400' 
                              : Number(trade.rMultiple) === 0 
                              ? 'border-zinc-800 text-zinc-400' 
                              : 'border-rose-950/60 bg-rose-950/15 text-rose-400'
                          }`}
                        />
                      </div>

                      <div className="col-span-full">
                        <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-500 mb-0.5">Date, Time & Duration</label>
                        <div className="grid grid-cols-[1.3fr_1fr] gap-1.5">
                          <input
                            type="date"
                            value={trade.date || ''}
                            onChange={(e) => handleFieldChange(idx, 'date', e.target.value)}
                            className="text-[10px] font-mono text-zinc-300 w-full bg-zinc-900 border border-zinc-800 rounded px-1.5 py-1 focus:outline-none"
                          />
                          <div className="contents">
                            <input
                              type="time"
                              value={trade.time || ''}
                              onChange={(e) => handleFieldChange(idx, 'time', e.target.value)}
                              className="text-[10px] font-mono text-zinc-300 w-full min-w-0 bg-zinc-900 border border-zinc-800 rounded px-1.5 py-1 focus:outline-none"
                            />
                            <input
                              type="number"
                              placeholder="Duration (min)"
                              value={trade.duration || ''}
                              onChange={(e) => handleFieldChange(idx, 'duration', e.target.value === '' ? '' : parseInt(e.target.value, 10))}
                              className="text-[10px] font-mono text-zinc-300 w-full min-w-0 bg-zinc-900 border border-zinc-800 rounded px-1.5 py-1 focus:outline-none text-center"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Row 4: Custom Tags list & entry */}
                    <div className="border-t border-zinc-850 pt-2 flex flex-col gap-1.5">
                      <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-500">Custom Tags</label>
                      <div className="flex flex-wrap gap-1">
                        {(trade.tags || []).map(t => (
                          <span 
                            key={t}
                            className="inline-flex items-center gap-0.5 text-[9px] font-mono font-bold bg-zinc-800 text-zinc-300 px-1.5 py-0.5 rounded border border-zinc-700/80"
                          >
                            <span>{t}</span>
                            <button
                              type="button"
                              onClick={() => removeTagFromTrade(trade.id, t)}
                              className="text-zinc-500 hover:text-rose-455 font-extrabold cursor-pointer ml-0.5 text-[8px]"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                      
                      {/* Interactive suggestion buttons for quick entry tagging */}
                      <div className="flex flex-wrap gap-1 mt-0.5">
                        {quickTags.map(suggestedTag => {
                          const alreadyHas = trade.tags?.includes(suggestedTag);
                          if (alreadyHas) return null;
                          return (
                            <button
                              type="button"
                              key={suggestedTag}
                              onClick={() => addTagToTrade(trade.id, suggestedTag)}
                              className="text-[8px] font-mono px-1.5 py-0.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 rounded border border-zinc-800 transition-colors cursor-pointer"
                            >
                              +{suggestedTag}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          placeholder="Type tag (e.g. London Session)"
                          value={rowTagInputs[trade.id] || ''}
                          onChange={(e) => setRowInputValue(trade.id, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addTagToTrade(trade.id, rowTagInputs[trade.id] || '');
                              setRowInputValue(trade.id, '');
                            }
                          }}
                          className="text-[10px] font-mono w-full bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-zinc-100 placeholder:text-zinc-650 focus:outline-none focus:border-zinc-500"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            addTagToTrade(trade.id, rowTagInputs[trade.id] || '');
                            setRowInputValue(trade.id, '');
                          }}
                          className="text-[10px] font-mono text-zinc-300 hover:text-zinc-100 bg-zinc-800 px-2.5 py-1 rounded border border-zinc-700 cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    </div>

                  </div>
                );
              })}
            </div>
          )}

          {/* Desktop Table View - Hidden on mobile screens but scrollable where applicable */}
          {showsTable && (<div className="overflow-x-auto rounded-lg border border-zinc-800/80 max-h-[500px] overflow-y-auto w-full">
            <table className="w-full text-left border-collapse bg-zinc-950/40 min-w-[1160px]">
              <thead className="sticky top-0 z-10">
                <tr className="bg-zinc-950 border-b border-zinc-800 text-zinc-400 text-[10px] uppercase tracking-wider font-mono">
                  <th className="py-3 px-2 w-12 text-center">Trade #</th>
                  <th className="py-3 px-2 w-28">Pair</th>
                  <th className="py-3 px-2 w-28 min-w-28 text-center">Direction</th>
                  <th className="py-3 px-2 w-28">Entry</th>
                  <th className="py-3 px-2 w-28">Stop Loss</th>
                  <th className="py-3 px-2 w-28">Exit</th>
                  <th className="py-3 px-2 w-32">Outcome</th>
                  <th className="py-3 px-2 w-24">Total R</th>
                  <th className="py-3 px-2 w-32">Date & Time</th>
                  <th className="py-3 px-2 w-20 text-center">Duration</th>
                  <th className="py-3 px-2 w-16 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {pages.shown.map((trade) => {
                  const idx = trades.findIndex(t => t.id === trade.id);
                  if (idx === -1) return null;

                  const setRowInputValue = (tradeId: string, val: string) => {
                    setRowTagInputs(prev => ({ ...prev, [tradeId]: val }));
                  };

                  const isHighVol = trade.tags && Array.isArray(trade.tags) && trade.tags.some(tag => {
                    if (!tag) return false;
                    const clean = tag.trim().toLowerCase();
                    return clean === 'high vol' || clean === 'highvol' || clean === 'high-vol';
                  });

                  return (
                    <tr 
                      key={trade.id} 
                      className={`transition-all duration-300 ${
                        isHighVol 
                          ? 'bg-amber-950/10 hover:bg-amber-950/15'
                          : selectedRowIndex === idx 
                          ? 'bg-zinc-850/25' 
                          : 'hover:bg-zinc-900/30'
                      }`}
                      onFocus={() => setSelectedRowIndex(idx)}
                      onBlur={() => setSelectedRowIndex(null)}
                    >
                      {/* Trade Number */}
                      <td className="py-2 px-2 font-mono text-center text-zinc-550 text-xs font-semibold relative">
                        {isHighVol && (
                          <div className="absolute left-0 top-0 bottom-0 w-1 bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.65)]" />
                        )}
                        <div className="flex items-center justify-center gap-1 font-mono">
                          {isHighVol && (
                            <Zap className="w-3.5 h-3.5 text-amber-500 fill-amber-500/20 shrink-0" />
                          )}
                          <span>{trade.tradeNumber}</span>
                        </div>
                      </td>

                      {/* Pair Input Field */}
                      <td className="py-1 px-2">
                        <input
                          type="text"
                          value={trade.pair || ''}
                          placeholder="e.g. BTC"
                          onChange={(e) => handleFieldChange(idx, 'pair', e.target.value.toUpperCase())}
                          className="text-xs font-mono w-full bg-zinc-900 border border-zinc-805/85 hover:border-zinc-700 rounded px-2 py-1 text-zinc-100 focus:outline-none focus:border-zinc-500 uppercase"
                        />
                      </td>

                      {/* Direction Selector */}
                      <td className="py-1 px-2">
                        <select
                          value={trade.direction || 'long'}
                          onChange={(e) => handleFieldChange(idx, 'direction', e.target.value)}
                          className={`text-xs font-mono font-semibold px-1 py-1 rounded w-full border bg-zinc-90 w-full focus:outline-none focus:border-zinc-500 ${
                            (trade.direction || 'long') === 'long'
                              ? 'border-emerald-900/40 bg-zinc-900 text-emerald-400'
                              : 'border-rose-900/40 bg-zinc-900 text-rose-455'
                          }`}
                        >
                          <option value="long" className="bg-zinc-950 text-emerald-400">LONG</option>
                          <option value="short" className="bg-zinc-950 text-rose-400">SHORT</option>
                        </select>
                      </td>

                      {/* Entry Price Input */}
                      <td className="py-1 px-2">
                        <input
                          type="number"
                          step="any"
                          placeholder="Entry"
                          value={trade.entryPrice ?? ''}
                          onChange={(e) => handleFieldChange(idx, 'entryPrice', e.target.value)}
                          className="text-xs font-mono w-full bg-zinc-900 border border-zinc-805/85 hover:border-zinc-700 rounded px-2 py-1 text-zinc-100 focus:outline-none focus:border-zinc-500"
                        />
                      </td>

                      {/* Stop Loss Price Input */}
                      <td className="py-1 px-2">
                        <input
                          type="number"
                          step="any"
                          placeholder="Stop"
                          value={trade.stopLoss ?? ''}
                          onChange={(e) => handleFieldChange(idx, 'stopLoss', e.target.value)}
                          className="text-xs font-mono w-full bg-zinc-900 border border-zinc-805/85 hover:border-zinc-700/85 rounded px-2 py-1 text-zinc-100 focus:outline-none focus:border-zinc-500"
                        />
                      </td>

                      {/* Exit Price Input */}
                      <td className="py-1 px-2">
                        <input
                          type="number"
                          step="any"
                          placeholder="Exit"
                          value={trade.exitPrice ?? ''}
                          onChange={(e) => handleFieldChange(idx, 'exitPrice', e.target.value)}
                          className="text-xs font-mono w-full bg-zinc-900 border border-zinc-805/85 hover:border-zinc-700/85 rounded px-2 py-1 text-zinc-100 focus:outline-none focus:border-zinc-500"
                        />
                      </td>

                      {/* Outcome Dropdown Select (Auto calculated but allow override) */}
                      <td className="py-1 px-2">
                        <select
                          value={trade.outcome}
                          onChange={(e) => handleFieldChange(idx, 'outcome', e.target.value)}
                          className={`text-xs font-semibold px-2 py-1 rounded w-full border font-mono bg-zinc-900 focus:outline-none focus:ring-1 ${
                            trade.outcome === 'win' 
                              ? 'border-emerald-950 bg-emerald-555/10 text-emerald-400 focus:ring-emerald-500 font-bold' 
                              : trade.outcome === 'loss' 
                              ? 'border-rose-955 bg-rose-500/10 text-rose-455 focus:ring-rose-500 font-bold' 
                              : trade.outcome === 'breakeven'
                              ? 'border-zinc-800 bg-zinc-500/10 text-zinc-400 focus:ring-zinc-500 font-bold'
                              : 'border-zinc-800/80 bg-zinc-900 text-zinc-500 focus:ring-zinc-500'
                          }`}
                        >
                          <option value="" className="bg-zinc-950 text-zinc-500">- EMPTY -</option>
                          <option value="win" className="bg-zinc-950 text-emerald-400">WIN</option>
                          <option value="loss" className="bg-zinc-950 text-rose-455">LOSS</option>
                          <option value="breakeven" className="bg-zinc-950 text-zinc-400">BREAKEVEN</option>
                        </select>
                      </td>

                      {/* R Multiple / Total R Input (Auto calculated but allow override) */}
                      <td className="py-1 px-2">
                        <div className="relative flex items-center">
                          <input
                            type="text"
                            placeholder="R"
                            value={trade.rMultiple}
                            onChange={(e) => handleFieldChange(idx, 'rMultiple', e.target.value)}
                            className={`text-xs font-mono font-bold w-full bg-zinc-900 border text-zinc-100 rounded px-2.5 py-1 focus:outline-none focus:border-zinc-500 ${
                              trade.rMultiple === ''
                                ? 'border-zinc-800 text-zinc-500'
                                : Number(trade.rMultiple) > 0 
                                ? 'border-emerald-950/60 bg-emerald-950/20 text-emerald-400' 
                                : Number(trade.rMultiple) === 0 
                                ? 'border-zinc-805 text-zinc-400' 
                                : 'border-rose-950/60 bg-rose-950/15 text-rose-450'
                            }`}
                          />
                          <span className="absolute right-2 text-[10px] font-mono text-zinc-500 pointer-events-none">R</span>
                        </div>
                      </td>

                      {/* Date & Time Input */}
                      <td className="py-1 px-2">
                        <div className="flex items-center gap-1 min-w-[130px]">
                          <input
                            type="date"
                            value={trade.date || ''}
                            onChange={(e) => handleFieldChange(idx, 'date', e.target.value)}
                            className="text-xs font-mono text-zinc-300 bg-zinc-900 border border-zinc-805 rounded px-1.5 py-1 focus:outline-none focus:border-zinc-500 w-[122px]"
                          />
                          <input
                            type="time"
                            value={trade.time || ''}
                            onChange={(e) => handleFieldChange(idx, 'time', e.target.value)}
                            className="text-xs font-mono text-zinc-300 bg-zinc-900 border border-zinc-805 rounded px-1.5 py-1 focus:outline-none focus:border-zinc-500 w-[96px]"
                          />
                        </div>
                      </td>

                      {/* Duration Input */}
                      <td className="py-1 px-2">
                        <input
                          type="number"
                          placeholder="Min"
                          value={trade.duration || ''}
                          onChange={(e) => handleFieldChange(idx, 'duration', e.target.value === '' ? '' : parseInt(e.target.value, 10))}
                          className="text-xs font-mono text-zinc-300 bg-zinc-900 border border-zinc-850 hover:border-zinc-700 rounded px-1.5 py-1 focus:outline-none focus:border-zinc-500 w-[96px] text-center"
                        />
                      </td>

                      {/* Delete Item Handle */}
                      <td className="py-1 px-2 text-center whitespace-nowrap">
                        <BacktestNote trade={trade} onChange={change => onUpdateTrades(trades.map(t => t.id === trade.id ? { ...t, ...change } : t))} />
                        <button
                          onClick={() => removeRow(idx)}
                          aria-label={`Delete trade ${trade.tradeNumber}`}
                          title="Delete trade"
                          className="text-zinc-600 hover:text-rose-400 transition-colors p-1 rounded-md hover:bg-rose-500/5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>)}
          <Pager pages={pages} name="trades" />
        </>
      )}

        </>
      )}
    </div>
  );
};

import React, { useState, useRef, useEffect } from 'react';
import { X, Check, PenTool, Upload, Trash2, FileSignature } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../api/client';

interface DigitalSignatureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectSignature?: (dataUri: string) => void;
  onSelectStamp?: (dataUri: string) => void;
  mode?: 'signature' | 'stamp' | 'both';
}

export default function DigitalSignatureModal({
  isOpen,
  onClose,
  onSelectSignature,
}: DigitalSignatureModalProps) {
  const [tab, setTab] = useState<'draw' | 'upload' | 'saved'>('draw');
  const [signatures, setSignatures] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState('My Digital Signature');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      fetchSavedSignatures();
    }
  }, [isOpen]);

  const fetchSavedSignatures = async () => {
    try {
      const res = await api.get('/signatures/');
      setSignatures(res.data);
    } catch (err) {
      console.error('Failed to load signatures', err);
    }
  };

  // Canvas drawing handlers
  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    setIsDrawing(true);
    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    ctx.beginPath();
    ctx.moveTo(clientX - rect.left, clientY - rect.top);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineTo(clientX - rect.left, clientY - rect.top);
    ctx.stroke();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const handleSaveCanvasSignature = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUri = canvas.toDataURL('image/png');

    setLoading(true);
    try {
      await api.post('/signatures/', {
        title,
        image_data: dataUri,
        is_default: true,
      });
      toast.success('Digital signature saved');
      if (onSelectSignature) onSelectSignature(dataUri);
      onClose();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || 'Failed to save signature');
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Please upload an image file (PNG/JPEG)');
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      const dataUri = event.target?.result as string;
      try {
        await api.post('/signatures/', {
          title: file.name.replace(/\.[^/.]+$/, ''),
          image_data: dataUri,
        });
        toast.success('Digital signature uploaded');
        if (onSelectSignature) onSelectSignature(dataUri);
        onClose();
      } catch (err: any) {
        toast.error('Failed to save signature');
      }
    };
    reader.readAsDataURL(file);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-card text-card-foreground border border-border rounded-xl shadow-2xl w-full max-w-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/30">
          <div className="flex items-center gap-2 font-semibold text-foreground text-lg">
            <FileSignature className="text-primary" size={22} />
            <span>Digital Signatures</span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-border bg-muted/10 px-6 gap-2 pt-2">
          <button
            onClick={() => setTab('draw')}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-all ${
              tab === 'draw'
                ? 'border-primary text-primary bg-background'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <PenTool size={14} /> Draw Signature
          </button>
          <button
            onClick={() => setTab('saved')}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-all ${
              tab === 'saved'
                ? 'border-primary text-primary bg-background'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <FileSignature size={14} /> Saved Signatures ({signatures.length})
          </button>
          <button
            onClick={() => setTab('upload')}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-all ${
              tab === 'upload'
                ? 'border-primary text-primary bg-background'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Upload size={14} /> Upload PNG/SVG
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {tab === 'draw' && (
            <div className="space-y-4">
              <div>
                <label className="text-xs font-medium text-muted-foreground block mb-1">
                  Signature Label
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded-md border border-input bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  placeholder="e.g. Rohan - Executive Signature"
                />
              </div>

              <div className="border-2 border-dashed border-border rounded-lg bg-slate-50 relative overflow-hidden">
                <canvas
                  ref={canvasRef}
                  width={500}
                  height={180}
                  onMouseDown={startDrawing}
                  onMouseMove={draw}
                  onMouseUp={stopDrawing}
                  onMouseLeave={stopDrawing}
                  onTouchStart={startDrawing}
                  onTouchMove={draw}
                  onTouchEnd={stopDrawing}
                  className="w-full h-[180px] cursor-crosshair touch-none"
                />
                <button
                  onClick={clearCanvas}
                  className="absolute top-2 right-2 px-2 py-1 text-[10px] font-semibold bg-white/90 border border-slate-300 rounded text-slate-700 hover:bg-white shadow-sm flex items-center gap-1"
                >
                  <Trash2 size={12} /> Clear
                </button>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium border border-border rounded-lg hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveCanvasSignature}
                  disabled={loading}
                  className="px-4 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 flex items-center gap-1.5 shadow-sm"
                >
                  <Check size={14} /> Attach & Save Signature
                </button>
              </div>
            </div>
          )}

          {tab === 'saved' && (
            <div className="space-y-3">
              {signatures.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground text-xs">
                  No saved signatures found. Switch to "Draw Signature" tab to create one.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3">
                  {signatures.map((sig) => (
                    <div
                      key={sig.id}
                      onClick={() => {
                        if (onSelectSignature) onSelectSignature(sig.image_data);
                        toast.success('Signature selected');
                        onClose();
                      }}
                      className="p-3 border border-border rounded-lg bg-background hover:border-primary cursor-pointer transition-all flex items-center justify-between group shadow-sm"
                    >
                      <div className="flex items-center gap-3">
                        <div className="bg-slate-100 p-2 rounded border border-slate-200 min-w-[120px] flex items-center justify-center">
                          <img src={sig.image_data} alt={sig.title} className="max-h-12 object-contain" />
                        </div>
                        <div>
                          <div className="text-xs font-semibold text-foreground">{sig.title}</div>
                          <div className="text-[10px] text-muted-foreground">
                            Created: {new Date(sig.created).toLocaleDateString()}
                          </div>
                        </div>
                      </div>
                      <button className="px-3 py-1.5 text-xs bg-primary/10 text-primary group-hover:bg-primary group-hover:text-primary-foreground rounded font-medium transition-colors">
                        Select
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'upload' && (
            <div className="space-y-4 text-center py-6">
              <div className="border-2 border-dashed border-border rounded-xl p-8 hover:border-primary transition-colors cursor-pointer relative bg-muted/10">
                <input
                  type="file"
                  accept="image/png,image/svg+xml,image/jpeg"
                  onChange={handleFileUpload}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                />
                <Upload className="mx-auto text-primary mb-2" size={32} />
                <div className="text-xs font-semibold text-foreground">
                  Click to upload signature image
                </div>
                <div className="text-[10px] text-muted-foreground mt-1">
                  Supports PNG with transparent background, SVG, or JPEG (Max 5MB)
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}


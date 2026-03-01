import React, { useState, useRef, useEffect } from 'react';
import { Upload, FileAudio, X, ArrowRight, CheckCircle, AlertTriangle, UserCheck, UserX, RotateCcw, ShieldAlert, Mic, Square } from 'lucide-react';

type Stage = 'upload_suspicious' | 'analyzing_deepfake' | 'deepfake_results' | 'provide_reference' | 'analyzing_speaker' | 'final_results';

export default function App() {
  const [stage, setStage] = useState<Stage>('upload_suspicious');
  const [suspiciousFile, setSuspiciousFile] = useState<File | null>(null);
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [refType, setRefType] = useState<'upload' | 'record'>('upload');
  
  const [deepfakeResult, setDeepfakeResult] = useState<{ result: string; confidence: number } | null>(null);
  const [speakerResult, setSpeakerResult] = useState<{ similarity: number; match: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const suspInputRef = useRef<HTMLInputElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, type: 'susp' | 'ref') => {
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      if (file.size > 10 * 1024 * 1024) {
        setErrorMessage('File is too large. Maximum size is 10MB.');
        return;
      }
      setErrorMessage('');
      if (type === 'susp') setSuspiciousFile(file);
      else setReferenceFile(file);
    }
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const file = new File([audioBlob], "live_recording.webm", { type: 'audio/webm' });
        setReferenceFile(file);
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorder.start();
      setIsRecording(true);
      setRecordingTime(0);
      timerRef.current = window.setInterval(() => setRecordingTime(prev => prev + 1), 1000);
    } catch (err) {
      setErrorMessage("Microphone access denied.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const handleAnalyzeDeepfake = async () => {
    if (!suspiciousFile) return;
    setStage('analyzing_deepfake');
    setErrorMessage('');
    
    const formData = new FormData();
    formData.append('suspicious', suspiciousFile);

    try {
      const response = await fetch('/analyze', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Analysis failed');
      }

      const data = await response.json();
      
      setDeepfakeResult({
        result: data.deepfake_result,
        confidence: data.confidence
      });

      if (data.deepfake_result === 'FAKE') {
        setStage('deepfake_results');
      } else {
        // If REAL, we show the intermediate result but allow proceeding to Stage 2
        setStage('deepfake_results');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'An unexpected error occurred.');
      setStage('upload_suspicious');
    }
  };

  const handleAnalyzeSpeaker = async () => {
    if (!suspiciousFile || !referenceFile) return;
    setStage('analyzing_speaker');
    setErrorMessage('');
    
    const formData = new FormData();
    formData.append('suspicious', suspiciousFile);
    formData.append('reference', referenceFile);

    try {
      const response = await fetch('/analyze', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Analysis failed');
      }

      const data = await response.json();
      
      setSpeakerResult({
        similarity: data.speaker_similarity,
        match: data.speaker_verification
      });
      setStage('final_results');
    } catch (err: any) {
      setErrorMessage(err.message || 'An unexpected error occurred.');
      setStage('provide_reference');
    }
  };

  const resetAll = () => {
    setStage('upload_suspicious');
    setSuspiciousFile(null);
    setReferenceFile(null);
    setDeepfakeResult(null);
    setSpeakerResult(null);
    setRefType('upload');
    setErrorMessage('');
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-50 font-sans relative overflow-hidden flex flex-col items-center">
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
        <div className="absolute w-[400px] h-[400px] bg-blue-500/20 rounded-full blur-[80px] -top-[100px] -left-[100px] animate-pulse" style={{ animationDuration: '8s' }}></div>
        <div className="absolute w-[500px] h-[500px] bg-violet-500/10 rounded-full blur-[80px] -bottom-[200px] -right-[100px] animate-pulse" style={{ animationDuration: '12s' }}></div>
      </div>

      <div className="w-full max-w-3xl p-8 z-10 flex flex-col min-h-screen">
        <header className="text-center my-8 animate-fade-in-down flex flex-col items-center">
          <div className="bg-white p-2 rounded-full mb-4 shadow-[0_0_30px_rgba(255,255,255,0.1)]">
            <img 
              src="https://upload.wikimedia.org/wikipedia/en/thumb/4/4f/Netaji_Subhas_University_of_Technology.svg/220px-Netaji_Subhas_University_of_Technology.svg.png" 
              alt="NSUT Logo" 
              className="w-20 h-20 object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
          <h1 className="text-3xl md:text-4xl font-bold mb-2 bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent">
            Deepfake Audio Detection System
          </h1>
          <p className="text-slate-300 text-lg mb-1">Two-Stage Deepfake Detection & Speaker Verification</p>
          <p className="text-slate-400 italic">Under the guidance of Dr. Sanya Anees</p>
        </header>

        <main className="flex-1 flex flex-col">
          {errorMessage && (
            <div className="bg-red-500/10 text-red-300 p-4 rounded-xl border border-red-500/30 text-center text-sm mb-6">
              {errorMessage}
            </div>
          )}

          {/* STAGE 1: UPLOAD SUSPICIOUS */}
          {stage === 'upload_suspicious' && (
            <section className="bg-slate-800/60 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl flex flex-col gap-6 animate-fade-in-up">
              <h2 className="text-xl font-semibold text-white text-center mb-2">Stage 1: Upload Suspicious Audio</h2>
              
              {!suspiciousFile ? (
                <div 
                  className="border-2 border-dashed border-white/10 bg-white/5 hover:border-blue-400 hover:bg-blue-500/5 rounded-2xl p-10 text-center cursor-pointer transition-all"
                  onClick={() => suspInputRef.current?.click()}
                >
                  <Upload className="mx-auto mb-3 w-10 h-10 text-slate-400" />
                  <p className="text-slate-300 font-medium mb-1">Click to upload evidence</p>
                  <span className="text-xs text-slate-500">.wav, .mp3, .m4a, .opus (Max 10MB)</span>
                  <input type="file" ref={suspInputRef} onChange={(e) => handleFileChange(e, 'susp')} accept=".wav,.mp3,.m4a,.opus" className="hidden" />
                </div>
              ) : (
                <div className="flex items-center bg-white/5 p-4 rounded-xl border border-white/10">
                  <FileAudio className="text-blue-400 w-8 h-8 mr-4 flex-shrink-0" />
                  <span className="flex-1 font-medium truncate">{suspiciousFile.name}</span>
                  <button onClick={() => setSuspiciousFile(null)} className="text-slate-400 hover:text-red-400 p-2"><X size={20} /></button>
                </div>
              )}

              <button 
                onClick={handleAnalyzeDeepfake} disabled={!suspiciousFile}
                className="w-full bg-blue-600 hover:bg-blue-500 disabled:bg-white/10 disabled:text-slate-500 disabled:cursor-not-allowed text-white py-4 rounded-xl text-lg font-semibold flex justify-center items-center gap-2 transition-all"
              >
                <span>Run Deepfake Detection</span> <ArrowRight size={20} />
              </button>
            </section>
          )}

          {/* STAGE 1: ANALYZING */}
          {stage === 'analyzing_deepfake' && (
            <section className="flex flex-col items-center justify-center py-20">
              <div className="flex items-center gap-2 mb-6 h-12">
                {[0, 1, 2, 3].map(i => (
                  <div key={i} className="w-2 bg-blue-500 rounded-full animate-pulse" style={{ height: i % 2 === 0 ? '40px' : '20px', animationDelay: `${i * 0.15}s` }}></div>
                ))}
              </div>
              <p className="text-slate-300 text-xl font-medium animate-pulse">Analyzing for synthetic artifacts...</p>
            </section>
          )}

          {/* STAGE 1: RESULTS */}
          {stage === 'deepfake_results' && deepfakeResult && (
            <section className="bg-slate-800/60 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl animate-fade-in-up">
              <h2 className="text-center text-xl text-slate-300 mb-6 font-semibold">Stage 1: Authenticity Result</h2>
              
              <div className={`flex flex-col items-center justify-center p-6 rounded-2xl border mb-8 ${
                deepfakeResult.result === 'REAL' ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-red-500/10 border-red-500/30'
              }`}>
                {deepfakeResult.result === 'REAL' ? <CheckCircle size={48} className="text-emerald-400 mb-4" /> : <AlertTriangle size={48} className="text-red-400 mb-4" />}
                <h3 className={`text-2xl font-bold mb-2 ${deepfakeResult.result === 'REAL' ? 'text-emerald-400' : 'text-red-400'}`}>
                  {deepfakeResult.result === 'REAL' ? 'AUTHENTIC AUDIO' : 'DEEPFAKE DETECTED'}
                </h3>
                <p className="text-slate-300">SVM Confidence: <span className="font-bold text-white">{deepfakeResult.confidence.toFixed(1)}%</span></p>
              </div>

              {deepfakeResult.result === 'REAL' ? (
                <div className="text-center">
                  <p className="text-slate-300 mb-6">Since the audio appears authentic, proceed to Stage 2 for speaker verification.</p>
                  <button 
                    onClick={() => setStage('provide_reference')}
                    className="w-full bg-blue-600 hover:bg-blue-500 text-white py-4 rounded-xl text-lg font-semibold flex justify-center items-center gap-2 transition-all"
                  >
                    <span>Proceed to Speaker Verification</span> <ArrowRight size={20} />
                  </button>
                </div>
              ) : (
                <div className="text-center">
                  <p className="text-slate-300 mb-6">The audio is flagged as synthetic. Speaker verification is skipped.</p>
                  <button 
                    onClick={resetAll}
                    className="w-full bg-white/10 hover:bg-white/20 text-white py-4 rounded-xl text-lg font-semibold flex justify-center items-center gap-2 transition-all"
                  >
                    <RotateCcw size={20} /> <span>Analyze Another File</span>
                  </button>
                </div>
              )}
            </section>
          )}

          {/* STAGE 2: PROVIDE REFERENCE */}
          {stage === 'provide_reference' && (
            <section className="bg-slate-800/60 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl flex flex-col gap-6 animate-fade-in-up">
              <h2 className="text-xl font-semibold text-white text-center mb-2">Stage 2: Speaker Verification</h2>
              <p className="text-slate-300 text-center -mt-4 mb-2">Provide a reference audio of the claimed speaker.</p>
              
              <div className="flex bg-white/5 p-1 rounded-xl mb-2">
                <button 
                  onClick={() => setRefType('upload')}
                  className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${refType === 'upload' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'}`}
                >
                  Upload File
                </button>
                <button 
                  onClick={() => setRefType('record')}
                  className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${refType === 'record' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'}`}
                >
                  Record Live
                </button>
              </div>

              {!referenceFile ? (
                refType === 'upload' ? (
                  <div 
                    className="border-2 border-dashed border-white/10 bg-white/5 hover:border-blue-400 hover:bg-blue-500/5 rounded-2xl p-10 text-center cursor-pointer transition-all h-48 flex flex-col items-center justify-center"
                    onClick={() => refInputRef.current?.click()}
                  >
                    <Upload className="mx-auto mb-3 w-10 h-10 text-slate-400" />
                    <p className="text-slate-300 font-medium mb-1">Upload Reference Audio</p>
                    <input type="file" ref={refInputRef} onChange={(e) => handleFileChange(e, 'ref')} accept=".wav,.mp3,.m4a,.opus" className="hidden" />
                  </div>
                ) : (
                  <div className="border-2 border-dashed border-white/10 bg-white/5 rounded-2xl p-10 text-center h-48 flex flex-col items-center justify-center">
                    {!isRecording ? (
                      <button 
                        onClick={startRecording}
                        className="w-16 h-16 bg-red-500 hover:bg-red-600 rounded-full flex items-center justify-center transition-all shadow-[0_0_20px_rgba(239,68,68,0.4)]"
                      >
                        <Mic className="text-white w-8 h-8" />
                      </button>
                    ) : (
                      <div className="flex flex-col items-center">
                        <div className="text-red-400 font-mono text-xl mb-4 animate-pulse">
                          00:{recordingTime.toString().padStart(2, '0')}
                        </div>
                        <button 
                          onClick={stopRecording}
                          className="w-16 h-16 bg-slate-700 hover:bg-slate-600 rounded-full flex items-center justify-center transition-all border-2 border-red-500"
                        >
                          <Square className="text-red-500 w-6 h-6 fill-current" />
                        </button>
                      </div>
                    )}
                    <p className="text-slate-400 mt-4 text-sm">{isRecording ? 'Recording... Click stop when done' : 'Click mic to start recording'}</p>
                  </div>
                )
              ) : (
                <div className="flex items-center bg-white/5 p-4 rounded-xl border border-white/10">
                  <FileAudio className="text-blue-400 w-8 h-8 mr-4 flex-shrink-0" />
                  <span className="flex-1 font-medium truncate">{referenceFile.name}</span>
                  <button onClick={() => setReferenceFile(null)} className="text-slate-400 hover:text-red-400 p-2"><X size={20} /></button>
                </div>
              )}

              <button 
                onClick={handleAnalyzeSpeaker} disabled={!referenceFile}
                className="w-full bg-blue-600 hover:bg-blue-500 disabled:bg-white/10 disabled:text-slate-500 disabled:cursor-not-allowed text-white py-4 rounded-xl text-lg font-semibold flex justify-center items-center gap-2 transition-all"
              >
                <span>Verify Speaker</span> <ArrowRight size={20} />
              </button>
            </section>
          )}

          {/* STAGE 2: ANALYZING */}
          {stage === 'analyzing_speaker' && (
            <section className="flex flex-col items-center justify-center py-20">
              <div className="flex items-center gap-2 mb-6 h-12">
                {[0, 1, 2, 3].map(i => (
                  <div key={i} className="w-2 bg-violet-500 rounded-full animate-pulse" style={{ height: i % 2 === 0 ? '40px' : '20px', animationDelay: `${i * 0.15}s` }}></div>
                ))}
              </div>
              <p className="text-slate-300 text-xl font-medium animate-pulse">Comparing voice biometrics...</p>
            </section>
          )}

          {/* FINAL RESULTS */}
          {stage === 'final_results' && deepfakeResult && speakerResult && (
            <section className="bg-slate-800/60 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl animate-fade-in-up">
              <h2 className="text-center text-xl text-slate-300 mb-6 font-semibold">Final Analysis Report</h2>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
                {/* Stage 1 Result */}
                <div className="bg-white/5 p-6 rounded-2xl border border-white/10 flex flex-col items-center">
                  <span className="text-slate-400 text-xs uppercase tracking-wider mb-2">Stage 1: Authenticity</span>
                  <div className="flex items-center gap-2 mb-2">
                    <CheckCircle className="text-emerald-400" size={24} />
                    <span className="text-xl font-bold text-emerald-400">AUTHENTIC</span>
                  </div>
                  <span className="text-slate-400 text-sm">Confidence: {deepfakeResult.confidence.toFixed(1)}%</span>
                </div>

                {/* Stage 2 Result */}
                <div className={`bg-white/5 p-6 rounded-2xl border border-white/10 flex flex-col items-center ${
                  speakerResult.match === 'MATCH' ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-red-500/30 bg-red-500/5'
                }`}>
                  <span className="text-slate-400 text-xs uppercase tracking-wider mb-2">Stage 2: Speaker Identity</span>
                  <div className="flex items-center gap-2 mb-2">
                    {speakerResult.match === 'MATCH' ? <UserCheck className="text-emerald-400" size={24} /> : <UserX className="text-red-400" size={24} />}
                    <span className={`text-xl font-bold ${speakerResult.match === 'MATCH' ? 'text-emerald-400' : 'text-red-400'}`}>
                      {speakerResult.match}
                    </span>
                  </div>
                  <span className="text-slate-400 text-sm">Similarity Score: {speakerResult.similarity.toFixed(4)}</span>
                </div>
              </div>

              <div className="text-center">
                <button 
                  onClick={resetAll}
                  className="w-full bg-blue-600 hover:bg-blue-500 text-white py-4 rounded-xl text-lg font-semibold flex justify-center items-center gap-2 transition-all"
                >
                  <RotateCcw size={20} /> <span>Analyze New Case</span>
                </button>
              </div>
            </section>
          )}
        </main>
        
        <footer className="mt-12 text-center text-slate-500 text-sm">
          <p>© 2026 Netaji Subhas University of Technology (NSUT)</p>
          <p className="mt-1">Project Members: Aman Kumar Jha, Divyesh Kumar, Rohan Sethi, Vaibhav Singh</p>
        </footer>
      </div>
    </div>
  );
}

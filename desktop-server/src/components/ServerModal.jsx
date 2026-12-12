import { useEffect, useRef, useState } from 'react';
import { QRCode } from 'antd';
import { getSongs, exportLibrary, exportData, importLibrary, getWrappedStatus, getPairingInfo } from '../api/client';

export default function ServerModal({ onClose, online, devMode = false, onRefreshSongs, onRefreshAnalytics }) {
  const [transferStatus, setTransferStatus] = useState(null);
  const [wrappedNote, setWrappedNote] = useState(null);
  const [showQr, setShowQr] = useState(false);
  const [qrTarget, setQrTarget] = useState('github');
  const [pairingInfo, setPairingInfo] = useState(null);
  const [pairingErr, setPairingErr] = useState(null);
  const importRef = useRef(null);

  useEffect(() => {
    getWrappedStatus().then(d => setWrappedNote(d.should_notify ? d.message : null)).catch(() => {});
  }, []);

  const handleToggleQr = async () => {
    if (showQr) {
      setShowQr(false);
      return;
    }
    setShowQr(true);
    setPairingErr(null);
    try {
      const info = await getPairingInfo();
      setPairingInfo(info);
    } catch (err) {
      setPairingErr(err.message);
    }
  };

  const handleExportLibrary = async () => {
    setTransferStatus({ ok: true, msg: 'Preparing library export...' });
    try {
      await exportLibrary();
      setTransferStatus({ ok: true, msg: 'Library export finished (spectrum-library.zip downloaded).' });
    } catch (err) {
      setTransferStatus({ ok: false, msg: err.message });
    }
  };

  const handleExportData = async () => {
    setTransferStatus({ ok: true, msg: 'Preparing full data export...' });
    try {
      await exportData();
      setTransferStatus({ ok: true, msg: 'Data export finished (spectrum-data.zip downloaded).' });
    } catch (err) {
      setTransferStatus({ ok: false, msg: err.message });
    }
  };

  const handleImportPick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!window.confirm('Replace this library with the imported one? This overwrites songs, stats, and files on this laptop.')) return;
    setTransferStatus({ ok: true, msg: 'Importing...' });
    try {
      await importLibrary(file);
      setTransferStatus({ ok: true, msg: 'Library imported. Refreshing...' });
      const data = await getSongs();
      await Promise.all([
        Promise.resolve(onRefreshSongs?.(data)),
        Promise.resolve(onRefreshAnalytics?.()),
      ]);
      setTransferStatus({ ok: true, msg: `Import finished (${Array.isArray(data) ? data.length : 0} songs loaded).` });
    } catch (err) {
      setTransferStatus({ ok: false, msg: err.message });
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <h3>Settings</h3>
          <button className="modal__close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal__body">
          <div className="server-status-row">
            <span className={`badge ${online ? 'badge--online' : 'badge--offline'}`}>
              {online ? 'Server Online' : 'Server Offline'}
            </span>
          </div>

          {wrappedNote && (
            <p className="msg" style={{ background: '#3a2a00', color: '#ffe08a', padding: '.6rem .8rem', borderRadius: 8 }}>
              {wrappedNote}
            </p>
          )}

          <div className="btn-group" style={{ marginTop: '1rem' }}>
            <button className="btn" onClick={handleToggleQr}>
              {showQr ? 'Hide Pairing QR' : 'Pair Phone (QR)'}
            </button>
            <button className="btn" onClick={() => importRef.current?.click()}>Import Library</button>
            <button className="btn" onClick={handleExportLibrary}>Export Library</button>
            <button className="btn" onClick={handleExportData}>Export Data</button>
            <input ref={importRef} type="file" accept=".zip,application/zip" style={{ display: 'none' }} onChange={handleImportPick} />
          </div>

          {showQr && (
            <div style={{
              marginTop: '1rem',
              padding: '1rem',
              borderRadius: 10,
              background: 'rgba(255,255,255,0.05)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '0.6rem',
              textAlign: 'center',
            }}>
              {pairingErr ? (
                <p className="msg msg--err">{pairingErr}</p>
              ) : pairingInfo ? (
                <>
                  {devMode && (
                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                      <button
                        className="btn"
                        onClick={() => setQrTarget('github')}
                        style={{ opacity: qrTarget === 'github' ? 1 : 0.5, padding: '0.25rem 0.65rem', fontSize: '0.78rem' }}
                      >
                        GitHub Pages
                      </button>
                      <button
                        className="btn"
                        onClick={() => setQrTarget('local')}
                        style={{ opacity: qrTarget === 'local' ? 1 : 0.5, padding: '0.25rem 0.65rem', fontSize: '0.78rem' }}
                      >
                        Local Dev (:5173)
                      </button>
                    </div>
                  )}
                  <div style={{ background: '#fff', padding: 10, borderRadius: 8 }}>
                    <QRCode
                      value={devMode && qrTarget === 'local' ? pairingInfo.local_pairing_url : pairingInfo.pairing_url}
                      size={200}
                      bordered={false}
                      color="#000000"
                      bgColor="#ffffff"
                    />
                  </div>
                </>
              ) : (
                <div style={{ fontSize: '0.85rem', opacity: 0.7 }}>Generating QR code...</div>
              )}
            </div>
          )}

          {transferStatus && <p className={transferStatus.ok ? 'msg msg--ok' : 'msg msg--err'}>{transferStatus.msg}</p>}
        </div>
      </div>
    </div>
  );
}

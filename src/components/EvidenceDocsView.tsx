import React, { useMemo, useState } from 'react';
import { Download, FileCheck2, Lock, Search, ShieldCheck } from 'lucide-react';
import type { EvidenceClaim, WorkflowDocument } from '../engine/types.ts';

interface EvidenceDocsViewProps {
  documents: WorkflowDocument[];
  claims: EvidenceClaim[];
  onVerifyDocument: (
    docId: string
  ) => Promise<{ verified: boolean; artifactHash: string; publicKeyFingerprint: string }>;
}

export const EvidenceDocsView: React.FC<EvidenceDocsViewProps> = ({
  documents,
  claims,
  onVerifyDocument,
}) => {
  const [selectedDocId, setSelectedDocId] = useState<string>(documents[0]?.id ?? '');
  const [query, setQuery] = useState('');
  const [verifiedMap, setVerifiedMap] = useState<
    Record<string, { verified: boolean; fingerprint: string }>
  >({});

  const filteredDocs = useMemo(() => {
    if (!query.trim()) return documents;
    return documents.filter(
      (d) =>
        d.title.toLowerCase().includes(query.toLowerCase()) ||
        d.markdown.toLowerCase().includes(query.toLowerCase())
    );
  }, [documents, query]);

  const activeDoc =
    filteredDocs.find((d) => d.id === selectedDocId) ?? filteredDocs[0];

  const docClaims = useMemo(() => {
    if (!activeDoc) return [];
    return claims.filter((c) => activeDoc.claimIds.includes(c.id));
  }, [activeDoc, claims]);

  const handleVerify = async (docId: string) => {
    const res = await onVerifyDocument(docId);
    setVerifiedMap((prev) => ({
      ...prev,
      [docId]: { verified: res.verified, fingerprint: res.publicKeyFingerprint },
    }));
  };

  const handleDownload = (doc: WorkflowDocument) => {
    const blob = new Blob([doc.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${doc.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadTypst = (doc: WorkflowDocument) => {
    const blob = new Blob([doc.typstSource || `#heading[${doc.title}]\n`], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${doc.id}.typ`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadProvenanceJson = (doc: WorkflowDocument) => {
    const bundle = {
      id: doc.id,
      missionId: doc.missionId,
      title: doc.title,
      version: doc.version,
      artifactHash: doc.artifactHash,
      signatureEd25519: doc.signatureEd25519,
      publicKeyFingerprint: doc.publicKeyFingerprint,
      modelProfile: doc.modelProfile,
      signedAt: doc.signedAt,
      linkedClaims: claims.filter((c) => doc.claimIds.includes(c.id)),
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${doc.id}.provenance.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 gap-6 p-4 sm:p-6 xl:grid-cols-12">
      {/* Left List: Signed Workflow Documents */}
      <section
        aria-label="Workflow Documentation Library"
        className="rounded-xl border border-[#232B38] bg-[#11161E] p-4 xl:col-span-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-white">
            Signed Workflow Artifacts
          </h2>
          <span className="font-mono tabular-nums text-xs text-slate-400">
            {filteredDocs.length} docs
          </span>
        </div>

        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <label htmlFor="doc-search" className="sr-only">
            Search workflow documents
          </label>
          <input
            id="doc-search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter documents or SOP content..."
            className="w-full rounded-lg border border-[#232B38] bg-[#0D1117] py-2 pl-8 pr-3 text-xs text-white placeholder-slate-500 focus:border-[#E11D48] focus:outline-none"
          />
        </div>

        <div className="mt-4 space-y-2">
          {filteredDocs.length === 0 ? (
            <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4 text-center text-xs text-slate-400">
              No workflow documentation matches "{query}".
            </div>
          ) : (
            filteredDocs.map((doc) => {
              const selected = activeDoc?.id === doc.id;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => setSelectedDocId(doc.id)}
                  className={`w-full rounded-lg border p-3.5 text-left transition-colors ${
                    selected
                      ? 'border-[#E11D48]/60 bg-[#161C26]'
                      : 'border-[#232B38] bg-[#0D1117] hover:border-[#334155]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    <FileCheck2 className="h-3.5 w-3.5 shrink-0 text-[#FB7185]" />
                    <span className="truncate">{doc.title}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-400">
                    <span className="font-mono">v{doc.version}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums whitespace-nowrap">
                      {doc.claimIds.length} claims
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{doc.modelProfile}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right Viewer: Document & Provenance Claims */}
      <section
        aria-label="Document & Evidence Viewer"
        className="space-y-5 xl:col-span-8"
      >
        {!activeDoc ? (
          <div className="rounded-xl border border-[#232B38] bg-[#11161E] p-8 text-center text-sm text-slate-400">
            Select a workflow document to inspect its Ed25519 signature and claim ledger.
          </div>
        ) : (
          <>
            <div className="rounded-xl border border-[#232B38] bg-[#11161E] p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    {activeDoc.title}
                  </h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-400">
                    <span>{activeDoc.artifactHash.slice(0, 28)}...</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeDoc.publicKeyFingerprint}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleVerify(activeDoc.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#161C26] px-3 py-2 text-xs font-medium text-white hover:border-[#475569] whitespace-nowrap shrink-0"
                  >
                    <Lock className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Verify Ed25519</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadTypst(activeDoc)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#161C26] px-3 py-2 text-xs font-medium text-white hover:border-[#475569] whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5 text-sky-400" />
                    <span>Export .typ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadProvenanceJson(activeDoc)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#161C26] px-3 py-2 text-xs font-medium text-white hover:border-[#475569] whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5 text-amber-400" />
                    <span>Export .json</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownload(activeDoc)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-3 py-2 text-xs font-semibold text-white hover:bg-[#BE123C] whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export .md</span>
                  </button>
                </div>
              </div>

              {verifiedMap[activeDoc.id] && (
                <div
                  role="status"
                  className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/25 px-3.5 py-2 text-xs text-emerald-300"
                >
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <span>
                    {verifiedMap[activeDoc.id].verified
                      ? `Cryptographic verification succeeded (${verifiedMap[activeDoc.id].fingerprint})`
                      : 'Cryptographic signature failed verification'}
                  </span>
                </div>
              )}

              <pre className="mt-4 whitespace-pre-wrap rounded-lg border border-[#232B38] bg-[#0D1117] p-4 font-mono text-xs leading-relaxed text-slate-200">
                {activeDoc.markdown}
              </pre>
            </div>

            <div className="rounded-xl border border-[#232B38] bg-[#11161E] p-5">
              <h3 className="font-display text-sm font-semibold text-white">
                Linked Evidence Spans ({docClaims.length})
              </h3>
              <div className="mt-3 space-y-2.5">
                {docClaims.map((clm) => (
                  <div
                    key={clm.id}
                    className="rounded-lg border border-[#232B38] bg-[#0D1117] p-3.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-emerald-400">
                        {clm.sourceTitle}
                      </span>
                      <span className="font-mono tabular-nums text-slate-400">
                        offset {clm.spanOffset} · {(clm.confidence * 100).toFixed(0)}%
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                      {clm.claim}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};

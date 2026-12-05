import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  FlaskConical,
  History,
  Minus,
  Pause,
  Play,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import type { RLEpisode, StrategyArm, StrategyArmId } from '../engine/types.ts';
import {
  buildEpisodeTimeline,
  evaluateOfflineScenario,
  SCENARIO_PRESETS,
  type MockEnvironmentState,
  type OfflineScenarioResult,
} from '../engine/rlHarness.ts';

interface RLHarnessViewProps {
  episodes: RLEpisode[];
  banditArms: StrategyArm[];
  onToggleArm: (armId: StrategyArmId) => Promise<void>;
  onRunEval: () => Promise<void>;
}

export const RLHarnessView: React.FC<RLHarnessViewProps> = ({
  episodes,
  banditArms,
  onToggleArm,
  onRunEval,
}) => {
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'verified' | 'blocked'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [evalBusy, setEvalBusy] = useState(false);

  // Scenario Sandbox State
  const [activePresetIndex, setActivePresetIndex] = useState<number | null>(0);
  const [mockState, setMockState] = useState<MockEnvironmentState>(SCENARIO_PRESETS[0]);
  const [scenarioResult, setScenarioResult] = useState<OfflineScenarioResult | null>(() => {
    return evaluateOfflineScenario(banditArms, episodes, SCENARIO_PRESETS[0]);
  });
  const [isSimulating, setIsSimulating] = useState(false);

  // Timeline Replay State
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string>(
    () => episodes[episodes.length - 1]?.id ?? ''
  );
  const [scrubStepIndex, setScrubStepIndex] = useState<number>(5);
  const [isPlayingReplay, setIsPlayingReplay] = useState<boolean>(false);
  const timelineRef = useRef<HTMLElement | null>(null);

  const replayEpisode = useMemo(() => {
    return (
      episodes.find((ep) => ep.id === selectedEpisodeId) ??
      episodes[episodes.length - 1]
    );
  }, [episodes, selectedEpisodeId]);

  const replaySteps = useMemo(() => {
    return replayEpisode ? buildEpisodeTimeline(replayEpisode) : [];
  }, [replayEpisode]);

  const activeReplayStep = useMemo(() => {
    if (replaySteps.length === 0) return undefined;
    const clampedIdx = Math.max(0, Math.min(replaySteps.length - 1, scrubStepIndex - 1));
    return replaySteps[clampedIdx];
  }, [replaySteps, scrubStepIndex]);

  useEffect(() => {
    if (!isPlayingReplay) return;
    const maxSteps = Math.max(1, replaySteps.length);
    const timer = setInterval(() => {
      setScrubStepIndex((prev) => {
        if (prev >= maxSteps) {
          setIsPlayingReplay(false);
          return maxSteps;
        }
        return prev + 1;
      });
    }, 900);
    return () => clearInterval(timer);
  }, [isPlayingReplay, replaySteps.length]);

  const handleSelectReplayEpisode = (episodeId: string, startStep = 5, scrollIntoView = false) => {
    setSelectedEpisodeId(episodeId);
    setScrubStepIndex(startStep);
    setIsPlayingReplay(false);
    if (scrollIntoView) {
      timelineRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const handleTogglePlayReplay = () => {
    const maxSteps = Math.max(1, replaySteps.length);
    if (isPlayingReplay) {
      setIsPlayingReplay(false);
      return;
    }
    if (scrubStepIndex >= maxSteps) {
      setScrubStepIndex(1);
    }
    setIsPlayingReplay(true);
  };

  const handleApplyPreset = (index: number) => {
    setActivePresetIndex(index);
    const preset = SCENARIO_PRESETS[index];
    setMockState(preset);
    const result = evaluateOfflineScenario(banditArms, episodes, preset);
    setScenarioResult(result);
  };

  const handleRunOfflineEval = () => {
    setIsSimulating(true);
    setTimeout(() => {
      const res = evaluateOfflineScenario(banditArms, episodes, mockState);
      setScenarioResult(res);
      setIsSimulating(false);
    }, 180);
  };

  const handleResetSandbox = () => {
    setActivePresetIndex(0);
    setMockState(SCENARIO_PRESETS[0]);
    setScenarioResult(evaluateOfflineScenario(banditArms, episodes, SCENARIO_PRESETS[0]));
  };

  const stats = useMemo(() => {
    const count = episodes.length;
    const meanReward =
      count > 0
        ? episodes.reduce((acc, e) => acc + e.reward, 0) / count
        : 0;
    const verifiedCount = episodes.filter((e) => e.outcome === 'verified').length;
    const passRate = count > 0 ? (verifiedCount / count) * 100 : 0;
    const topArm = [...banditArms]
      .filter((a) => a.enabled)
      .sort((a, b) => b.ucbScore - a.ucbScore)[0];

    return { count, meanReward, passRate, topArm };
  }, [episodes, banditArms]);

  const filteredEpisodes = useMemo(() => {
    return episodes
      .filter((ep) => {
        if (outcomeFilter !== 'all' && ep.outcome !== outcomeFilter) return false;
        if (
          searchQuery.trim() &&
          !ep.missionTitle.toLowerCase().includes(searchQuery.toLowerCase()) &&
          !ep.strategyArm.toLowerCase().includes(searchQuery.toLowerCase())
        ) {
          return false;
        }
        return true;
      })
      .slice()
      .reverse();
  }, [episodes, outcomeFilter, searchQuery]);

  const chartPoints = useMemo(() => {
    const recent = episodes.slice(-14);
    if (recent.length === 0) return [];
    const width = 620;
    const height = 140;
    const stepX = recent.length > 1 ? width / (recent.length - 1) : width / 2;
    return recent.map((ep, idx) => {
      const x = 36 + idx * stepX;
      const y = 20 + (1 - Math.max(0, Math.min(1, ep.reward))) * height;
      return { ep, x, y };
    });
  }, [episodes]);

  const handleRunEval = async () => {
    setEvalBusy(true);
    await onRunEval();
    setEvalBusy(false);
  };

  return (
    <div className="space-y-6 p-4 sm:p-6">
      {/* Top Metric Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#232B38] bg-[#11161E] p-4">
          <div className="text-xs font-medium text-slate-400">Logged RL Episodes</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
            {stats.count}
          </div>
          <div className="mt-1 text-xs text-slate-500">Contextual strategy trajectories</div>
        </div>

        <div className="rounded-xl border border-[#232B38] bg-[#11161E] p-4">
          <div className="text-xs font-medium text-slate-400">Mean Episode Reward</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-emerald-400">
            {stats.meanReward.toFixed(3)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Bounded 0.000 – 1.000 scale</div>
        </div>

        <div className="rounded-xl border border-[#232B38] bg-[#11161E] p-4">
          <div className="text-xs font-medium text-slate-400">Leading UCB1 Policy</div>
          <div className="mt-2 truncate font-mono text-lg font-semibold text-white">
            {stats.topArm ? stats.topArm.id : 'None'}
          </div>
          <div className="mt-1 font-mono text-xs tabular-nums text-slate-400">
            UCB {stats.topArm ? stats.topArm.ucbScore.toFixed(3) : '0.000'}
          </div>
        </div>

        <div className="rounded-xl border border-[#232B38] bg-[#11161E] p-4">
          <div className="text-xs font-medium text-slate-400">Verification Pass Rate</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
            {stats.passRate.toFixed(1)}%
          </div>
          <div className="mt-1 text-xs text-slate-500">Grounded & Ed25519-signed</div>
        </div>
      </div>

      {/* Reward Trajectory & Strategy Bandit Arms */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section
          aria-label="Episode Reward Trajectory"
          className="rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                Episode Reward Trajectory
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Composite reward across grounding, determinism, latency, and operator sign-off
              </p>
            </div>
            <button
              type="button"
              onClick={handleRunEval}
              disabled={evalBusy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#BE123C] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{evalBusy ? 'Evaluating...' : 'Run Golden Eval'}</span>
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <svg
              viewBox="0 0 690 190"
              className="h-48 w-full min-w-[480px]"
              role="img"
              aria-label="RL episode reward trajectory chart"
            >
              {[0.25, 0.5, 0.75, 1.0].map((tick) => {
                const y = 20 + (1 - tick) * 140;
                return (
                  <g key={tick}>
                    <line
                      x1={32}
                      y1={y}
                      x2={670}
                      y2={y}
                      stroke="#1E2633"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={4}
                      y={y + 3}
                      fill="#64748B"
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {tick.toFixed(2)}
                    </text>
                  </g>
                );
              })}

              {chartPoints.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#E11D48"
                  strokeWidth="2"
                  points={chartPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                />
              )}

              {chartPoints.map((p) => {
                const isSelectedEp = replayEpisode?.id === p.ep.id;
                return (
                  <g
                    key={p.ep.id}
                    className="cursor-pointer"
                    onClick={() => handleSelectReplayEpisode(p.ep.id, 5, true)}
                  >
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isSelectedEp ? '6.5' : '4.5'}
                      fill={p.ep.outcome === 'blocked' ? '#DC2626' : '#22C55E'}
                      stroke={isSelectedEp ? '#F8FAFC' : '#090C10'}
                      strokeWidth={isSelectedEp ? '2' : '1.5'}
                    />
                    <text
                      x={p.x}
                      y={178}
                      textAnchor="middle"
                      fill={isSelectedEp ? '#FB7185' : '#94A3B8'}
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {p.ep.id}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        <section
          aria-label="Contextual Bandit Strategy Arms"
          className="rounded-xl border border-[#232B38] bg-[#11161E] p-5 xl:col-span-6"
        >
          <div>
            <h2 className="font-display text-sm font-semibold text-white">
              Strategy Policy Bandit Arms (UCB1)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Policy learning selects workflow templates — never raw model token weights
            </p>
          </div>

          <div className="mt-4 space-y-2.5">
            {banditArms.map((arm) => (
              <div
                key={arm.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#232B38] bg-[#0D1117] px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-sm font-medium text-white">{arm.label}</span>
                    <span className="font-mono text-xs text-slate-400 whitespace-nowrap">
                      ({arm.id})
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{arm.description}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-slate-300">
                    <span>Pulls: {arm.pulls}</span>
                    <span aria-hidden="true">·</span>
                    <span>Mean: {arm.meanReward.toFixed(3)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-400">
                      UCB1: {arm.ucbScore.toFixed(3)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleArm(arm.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    arm.enabled
                      ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300 hover:bg-emerald-950/50'
                      : 'border-[#334155] bg-[#161C26] text-slate-400 hover:text-white'
                  }`}
                >
                  {arm.enabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* RL Episode Timeline Replay Section */}
      <section
        ref={timelineRef}
        aria-label="RL Episode Timeline Replay"
        className="rounded-xl border border-[#232B38] bg-[#11161E] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232B38] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#FB7185]" />
              <h2 className="font-display text-sm font-semibold text-white">
                Episode Timeline Replay
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Scrub step-by-step through logged bandit decision episodes to inspect exact state hash transitions and cumulative reward attribution.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Replay Episode Selector"
              value={replayEpisode?.id ?? ''}
              onChange={(e) => handleSelectReplayEpisode(e.target.value, 5)}
              className="max-w-[320px] rounded-lg border border-[#232B38] bg-[#0D1117] px-3 py-1.5 font-mono text-xs text-white focus:border-[#E11D48] focus:outline-none"
            >
              {episodes
                .slice()
                .reverse()
                .map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    {ep.id} · {ep.strategyArm} ({ep.reward.toFixed(3)})
                  </option>
                ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setIsPlayingReplay(false);
                setScrubStepIndex(1);
              }}
              aria-label="Reset replay to step 1"
              className="inline-flex items-center gap-1 rounded-lg border border-[#334155] bg-[#0D1117] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Step 1</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsPlayingReplay(false);
                setScrubStepIndex((prev) => Math.max(1, prev - 1));
              }}
              disabled={scrubStepIndex <= 1}
              aria-label="Previous replay step"
              className="rounded-lg border border-[#334155] bg-[#0D1117] p-1.5 text-slate-300 hover:text-white disabled:opacity-40"
            >
              <SkipBack className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={handleTogglePlayReplay}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#BE123C] whitespace-nowrap shrink-0"
            >
              {isPlayingReplay ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>Replay</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setIsPlayingReplay(false);
                setScrubStepIndex((prev) => Math.min(replaySteps.length || 5, prev + 1));
              }}
              disabled={scrubStepIndex >= (replaySteps.length || 5)}
              aria-label="Next replay step"
              className="rounded-lg border border-[#334155] bg-[#0D1117] p-1.5 text-slate-300 hover:text-white disabled:opacity-40"
            >
              <SkipForward className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {replayEpisode && replaySteps.length > 0 && activeReplayStep ? (
          <div className="mt-4 space-y-4">
            {/* Step Scrubber Bar & Breadcrumb Track */}
            <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="font-mono text-[#FB7185]">{replayEpisode.id}</span>
                  <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
                  <span className="font-medium text-white">{replayEpisode.missionTitle}</span>
                </div>
                <span className="font-mono tabular-nums text-slate-300">
                  Step {activeReplayStep.stepNumber} / {replaySteps.length} · Elapsed{' '}
                  {activeReplayStep.elapsedMs}ms / {replayEpisode.latencyMs}ms
                </span>
              </div>

              <input
                type="range"
                min={1}
                max={replaySteps.length}
                step={1}
                value={scrubStepIndex}
                onChange={(e) => {
                  setIsPlayingReplay(false);
                  setScrubStepIndex(parseInt(e.target.value, 10));
                }}
                aria-label="Scrub episode step"
                className="mt-3 w-full accent-[#E11D48]"
              />

              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-5">
                {replaySteps.map((step) => {
                  const isActive = step.stepNumber === activeReplayStep.stepNumber;
                  const isReached = step.stepNumber <= activeReplayStep.stepNumber;
                  return (
                    <button
                      key={step.stepNumber}
                      type="button"
                      onClick={() => {
                        setIsPlayingReplay(false);
                        setScrubStepIndex(step.stepNumber);
                      }}
                      className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                        isActive
                          ? 'border-[#E11D48] bg-[#E11D48]/15 text-white'
                          : isReached
                            ? 'border-[#334155] bg-[#161C26] text-slate-200 hover:border-[#475569]'
                            : 'border-[#232B38] bg-[#090C10] text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 font-mono text-[11px]">
                        <span>Step {step.stepNumber}</span>
                        <span
                          className={`tabular-nums ${
                            step.deltaReward >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {step.deltaReward >= 0
                            ? `+${step.deltaReward.toFixed(3)}`
                            : step.deltaReward.toFixed(3)}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] font-medium">
                        {step.capability}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* State Transition & Cumulative Reward Calculation Grid */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4 lg:col-span-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-white">
                    {activeReplayStep.stepNumber}. {activeReplayStep.title}
                  </h3>
                  <span
                    className={`font-mono text-[11px] font-medium ${
                      activeReplayStep.status === 'blocked'
                        ? 'text-rose-400'
                        : 'text-emerald-400'
                    }`}
                  >
                    {activeReplayStep.tierLabel} · {activeReplayStep.status}
                  </span>
                </div>

                <div className="mt-3 rounded-md border border-[#1E2633] bg-[#090C10] p-3 font-mono text-xs">
                  <div className="text-[11px] text-slate-400">State Hash Transition</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-slate-200">
                    <span className="text-slate-400">{activeReplayStep.stateHashBefore}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#FB7185]" />
                    <span className="font-semibold text-white">{activeReplayStep.stateHashAfter}</span>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                  <div className="rounded bg-[#11161E] px-2.5 py-2 text-slate-300">
                    <div className="text-slate-500">Step Duration</div>
                    <div className="mt-0.5 font-semibold text-white">
                      {activeReplayStep.stepDurationMs}ms
                    </div>
                  </div>
                  <div className="rounded bg-[#11161E] px-2.5 py-2 text-slate-300">
                    <div className="text-slate-500">Step Tokens</div>
                    <div className="mt-0.5 font-semibold text-white">
                      {activeReplayStep.tokensUsed.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded bg-[#11161E] px-2.5 py-2 text-slate-300">
                    <div className="text-slate-500">Cumulative Tokens</div>
                    <div className="mt-0.5 font-semibold text-sky-400">
                      {activeReplayStep.cumulativeTokens.toLocaleString()}
                    </div>
                  </div>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-slate-300">
                  {activeReplayStep.decisionRationale}
                </p>
              </div>

              <div className="rounded-lg border border-[#232B38] bg-[#0D1117] p-4 lg:col-span-6">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-white">
                    Reward Attribution Calculation (Through Step {activeReplayStep.stepNumber})
                  </h3>
                  <span className="font-mono text-xs font-semibold tabular-nums text-emerald-400">
                    Total {activeReplayStep.cumulativeReward.toFixed(3)}
                  </span>
                </div>

                <div className="mt-3 space-y-1.5 font-mono text-xs tabular-nums">
                  {(
                    [
                      {
                        label: 'Grounding Score (0.55 weight)',
                        delta: activeReplayStep.deltaComponents.groundingScore,
                        cum: activeReplayStep.cumulativeComponents.groundingScore,
                        cls: 'text-emerald-400',
                      },
                      {
                        label: 'Determinism Bonus (0.25 weight)',
                        delta: activeReplayStep.deltaComponents.determinismBonus,
                        cum: activeReplayStep.cumulativeComponents.determinismBonus,
                        cls: 'text-sky-400',
                      },
                      {
                        label: 'Latency Penalty (-latency / 60s)',
                        delta: activeReplayStep.deltaComponents.latencyPenalty,
                        cum: activeReplayStep.cumulativeComponents.latencyPenalty,
                        cls: 'text-rose-400',
                      },
                      {
                        label: 'Token Cost Penalty (-tokens / 50k)',
                        delta: activeReplayStep.deltaComponents.costPenalty,
                        cum: activeReplayStep.cumulativeComponents.costPenalty,
                        cls: 'text-rose-400',
                      },
                      {
                        label: 'Operator Approval Gate Bonus',
                        delta: activeReplayStep.deltaComponents.humanApprovalBonus,
                        cum: activeReplayStep.cumulativeComponents.humanApprovalBonus,
                        cls: 'text-amber-400',
                      },
                    ] as const
                  ).map((row) => (
                    <div
                      key={row.label}
                      className="flex items-center justify-between gap-2 rounded bg-[#11161E] px-3 py-1.5"
                    >
                      <span className="font-sans text-[11px] text-slate-300">{row.label}</span>
                      <div className="flex items-center gap-3 text-[11px]">
                        <span className="text-slate-400">
                          Δ {row.delta >= 0 ? `+${row.delta.toFixed(3)}` : row.delta.toFixed(3)}
                        </span>
                        <span className={`font-semibold ${row.cls}`}>
                          {row.cum >= 0 ? `+${row.cum.toFixed(3)}` : row.cum.toFixed(3)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-[#232B38] pt-2.5 font-mono text-xs tabular-nums">
                  <span className="font-sans text-slate-400">
                    Step Delta:{' '}
                    <span className="font-mono font-semibold text-slate-200">
                      {activeReplayStep.deltaReward >= 0
                        ? `+${activeReplayStep.deltaReward.toFixed(3)}`
                        : activeReplayStep.deltaReward.toFixed(3)}
                    </span>
                  </span>
                  <span className="text-white">
                    Episode Target: <span className="font-semibold text-emerald-400">{replayEpisode.reward.toFixed(3)}</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-[#232B38] bg-[#0D1117] p-6 text-center text-xs text-slate-400">
            No logged RL episodes available for timeline replay yet.
          </div>
        )}
      </section>

      {/* Scenario Sandbox & Offline Evaluation Section */}
      <section
        aria-label="RL Policy Scenario Sandbox"
        className="rounded-xl border border-[#232B38] bg-[#11161E] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232B38] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-[#FB7185]" />
              <h2 className="font-display text-sm font-semibold text-white">
                RL Policy Scenario Sandbox (Offline Evaluation)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Define hypothetical environmental shifts (latency surges, egress bottlenecks, deterministic blitzes)
              to stress-test UCB1 bandit arm response without mutating production logs.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetSandbox}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#334155] bg-[#0D1117] px-3 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={handleRunOfflineEval}
              disabled={isSimulating}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E11D48] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#BE123C] disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{isSimulating ? 'Simulating...' : 'Trigger Offline Evaluation'}</span>
            </button>
          </div>
        </div>

        {/* Preset Selector */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-400">Environment Presets:</span>
          {SCENARIO_PRESETS.map((preset, idx) => {
            const isActive = activePresetIndex === idx;
            return (
              <button
                key={preset.name}
                type="button"
                onClick={() => handleApplyPreset(idx)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  isActive
                    ? 'border-[#E11D48] bg-[#E11D48]/15 text-white'
                    : 'border-[#232B38] bg-[#0D1117] text-slate-400 hover:border-[#334155] hover:text-slate-200'
                }`}
              >
                {preset.name}
              </button>
            );
          })}
          {activePresetIndex === null && (
            <span className="rounded-md border border-amber-500/40 bg-amber-950/20 px-2 py-0.5 text-[11px] text-amber-300">
              Customized
            </span>
          )}
        </div>

        {/* Interactive Mock Environment Controls */}
        <div className="mt-5 grid grid-cols-1 gap-4 rounded-lg border border-[#232B38] bg-[#0D1117] p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="sandbox-target-arm" className="block text-xs font-medium text-slate-300">
              Target Bandit Arm
            </label>
            <select
              id="sandbox-target-arm"
              value={mockState.targetArm}
              onChange={(e) => {
                setActivePresetIndex(null);
                setMockState((prev) => ({ ...prev, targetArm: e.target.value as StrategyArmId }));
              }}
              className="mt-1 w-full rounded-lg border border-[#232B38] bg-[#11161E] px-3 py-1.5 text-xs font-mono text-white focus:border-[#E11D48] focus:outline-none"
            >
              {banditArms.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label} ({a.id})
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-slate-300">
              <label htmlFor="sandbox-claim-ratio">Claim Verification Ratio</label>
              <span className="font-mono text-emerald-400 tabular-nums">
                {(mockState.claimRatio * 100).toFixed(0)}%
              </span>
            </div>
            <input
              id="sandbox-claim-ratio"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={mockState.claimRatio}
              onChange={(e) => {
                setActivePresetIndex(null);
                setMockState((prev) => ({ ...prev, claimRatio: parseFloat(e.target.value) }));
              }}
              className="mt-2 w-full accent-[#E11D48]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-slate-300">
              <label htmlFor="sandbox-det-ratio">Determinism Step Ratio</label>
              <span className="font-mono text-sky-400 tabular-nums">
                {(mockState.determinismRatio * 100).toFixed(0)}%
              </span>
            </div>
            <input
              id="sandbox-det-ratio"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={mockState.determinismRatio}
              onChange={(e) => {
                setActivePresetIndex(null);
                setMockState((prev) => ({ ...prev, determinismRatio: parseFloat(e.target.value) }));
              }}
              className="mt-2 w-full accent-[#E11D48]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-slate-300">
              <label htmlFor="sandbox-latency">Hypothetical Latency</label>
              <span className="font-mono text-slate-300 tabular-nums">
                {mockState.latencyMs}ms
              </span>
            </div>
            <input
              id="sandbox-latency"
              type="range"
              min="100"
              max="12000"
              step="100"
              value={mockState.latencyMs}
              onChange={(e) => {
                setActivePresetIndex(null);
                setMockState((prev) => ({ ...prev, latencyMs: parseInt(e.target.value, 10) }));
              }}
              className="mt-2 w-full accent-[#E11D48]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-slate-300">
              <label htmlFor="sandbox-tokens">Token Consumption</label>
              <span className="font-mono text-slate-300 tabular-nums">
                {mockState.tokenCount.toLocaleString()}
              </span>
            </div>
            <input
              id="sandbox-tokens"
              type="range"
              min="200"
              max="20000"
              step="200"
              value={mockState.tokenCount}
              onChange={(e) => {
                setActivePresetIndex(null);
                setMockState((prev) => ({ ...prev, tokenCount: parseInt(e.target.value, 10) }));
              }}
              className="mt-2 w-full accent-[#E11D48]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-slate-300">
              <label htmlFor="sandbox-pulls">Simulated Episode Pulls</label>
              <span className="font-mono text-slate-300 tabular-nums">
                {mockState.simulatedPulls} episodes
              </span>
            </div>
            <input
              id="sandbox-pulls"
              type="range"
              min="1"
              max="10"
              step="1"
              value={mockState.simulatedPulls}
              onChange={(e) => {
                setActivePresetIndex(null);
                setMockState((prev) => ({ ...prev, simulatedPulls: parseInt(e.target.value, 10) }));
              }}
              className="mt-2 w-full accent-[#E11D48]"
            />
          </div>

          <div className="flex flex-col justify-center space-y-2">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={mockState.humanApproved}
                onChange={(e) => {
                  setActivePresetIndex(null);
                  setMockState((prev) => ({ ...prev, humanApproved: e.target.checked }));
                }}
                className="h-4 w-4 rounded border-[#334155] bg-[#11161E] accent-[#E11D48]"
              />
              <span>Human Operator Approved (+0.18)</span>
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={mockState.faultInjected}
                onChange={(e) => {
                  setActivePresetIndex(null);
                  setMockState((prev) => ({
                    ...prev,
                    faultInjected: e.target.checked,
                    faultType: e.target.checked ? 'crawler_rate_limit' : 'none',
                  }));
                }}
                className="h-4 w-4 rounded border-[#334155] bg-[#11161E] accent-[#E11D48]"
              />
              <span className="text-rose-300">Inject Environmental Fault</span>
            </label>
          </div>

          {mockState.faultInjected && (
            <div>
              <label htmlFor="sandbox-fault-type" className="block text-xs font-medium text-rose-300">
                Fault Scenario Type
              </label>
              <select
                id="sandbox-fault-type"
                value={mockState.faultType ?? 'crawler_rate_limit'}
                onChange={(e) => {
                  setActivePresetIndex(null);
                  setMockState((prev) => ({
                    ...prev,
                    faultType: e.target.value as MockEnvironmentState['faultType'],
                  }));
                }}
                className="mt-1 w-full rounded-lg border border-rose-500/40 bg-[#11161E] px-3 py-1.5 text-xs text-rose-200 focus:border-rose-400 focus:outline-none"
              >
                <option value="crawler_rate_limit">Egress 429 Rate Limit</option>
                <option value="approval_denied">Operator Denies Gate</option>
                <option value="ssrf_blocked">SSRF Security Intercept</option>
                <option value="transient_timeout">WASM Execution Timeout</option>
              </select>
            </div>
          )}
        </div>

        {/* Offline Evaluation Results Display */}
        {scenarioResult && (
          <div className="mt-5 space-y-4">
            {/* Status & Analysis Callout */}
            <div
              role="status"
              className={`rounded-lg border p-4 text-xs ${
                scenarioResult.winningArmBaseline !== scenarioResult.winningArmSimulated
                  ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                  : 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {scenarioResult.winningArmBaseline !== scenarioResult.winningArmSimulated ? (
                    <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  )}
                  <span className="font-semibold uppercase tracking-wider">
                    {scenarioResult.winningArmBaseline !== scenarioResult.winningArmSimulated
                      ? 'Policy Regime Shift Detected'
                      : 'Policy Invariant Maintained'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-300">{scenarioResult.efficiencyAnalysis}</span>
                </div>

                <div className="font-mono text-xs tabular-nums text-slate-300 whitespace-nowrap">
                  Baseline Winner: <span className="text-white font-semibold">{scenarioResult.winningArmBaseline}</span> →
                  Simulated Winner: <span className="text-[#FB7185] font-semibold">{scenarioResult.winningArmSimulated}</span>
                </div>
              </div>
            </div>

            {/* Synthetic Episode Reward Breakdown */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#232B38] bg-[#0D1117] px-4 py-3 text-xs">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#FB7185]" />
                <span className="text-slate-300 font-medium">Hypothetical Episode Reward:</span>
                <span className="font-mono text-sm font-semibold tabular-nums text-white">
                  {scenarioResult.simulatedReward.toFixed(3)}
                </span>
                <span className="text-[11px] text-slate-500">
                  (Simulated across {mockState.simulatedPulls} pulls)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-slate-400">
                <span className="text-emerald-400">
                  Grounding: +{scenarioResult.components.groundingScore.toFixed(3)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-sky-400">
                  Determinism: +{scenarioResult.components.determinismBonus.toFixed(3)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-rose-400">
                  Latency: {scenarioResult.components.latencyPenalty.toFixed(3)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-rose-400">
                  Cost: {scenarioResult.components.costPenalty.toFixed(3)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-400">
                  Approval: +{scenarioResult.components.humanApprovalBonus.toFixed(3)}
                </span>
              </div>
            </div>

            {/* Arms Shift Comparison Table */}
            <div className="overflow-x-auto rounded-lg border border-[#232B38]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#232B38] bg-[#0D1117] text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Strategy Arm</th>
                    <th className="px-4 py-2.5 font-medium text-right">Baseline UCB1</th>
                    <th className="px-4 py-2.5 font-medium text-right">Simulated UCB1</th>
                    <th className="px-4 py-2.5 font-medium text-center">Δ UCB1 Response</th>
                    <th className="px-4 py-2.5 font-medium text-center">Rank Shift</th>
                    <th className="px-4 py-2.5 font-medium text-right">Mean Reward</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2633] bg-[#0D1117]/60">
                  {scenarioResult.armDeltas.map((delta) => {
                    const isTarget = delta.id === mockState.targetArm;
                    const deltaPositive = delta.deltaUcb > 0;
                    const deltaZero = delta.deltaUcb === 0;

                    return (
                      <tr
                        key={delta.id}
                        className={isTarget ? 'bg-[#E11D48]/10' : 'hover:bg-[#161C26]/50'}
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-white">{delta.label}</span>
                            <span className="font-mono text-[11px] text-slate-400">
                              ({delta.id})
                            </span>
                            {isTarget && (
                              <span className="rounded bg-[#E11D48]/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                                Target Arm
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-300">
                          {delta.baselineUcb.toFixed(3)}
                        </td>

                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-white">
                          {delta.simulatedUcb.toFixed(3)}
                        </td>

                        <td className="px-4 py-2.5 text-center font-mono tabular-nums">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                              deltaZero
                                ? 'text-slate-400'
                                : deltaPositive
                                  ? 'bg-emerald-950/40 text-emerald-400 border border-emerald-500/30'
                                  : 'bg-rose-950/40 text-rose-400 border border-rose-500/30'
                            }`}
                          >
                            {deltaZero ? (
                              <Minus className="h-3 w-3" />
                            ) : deltaPositive ? (
                              <ArrowUp className="h-3 w-3" />
                            ) : (
                              <ArrowDown className="h-3 w-3" />
                            )}
                            {deltaPositive ? `+${delta.deltaUcb.toFixed(3)}` : delta.deltaUcb.toFixed(3)}
                          </span>
                        </td>

                        <td className="px-4 py-2.5 text-center font-mono tabular-nums text-xs">
                          {delta.rankChange === 0 ? (
                            <span className="text-slate-400">
                              #{delta.baselineRank} (No change)
                            </span>
                          ) : delta.rankChange > 0 ? (
                            <span className="text-emerald-400 font-semibold">
                              #{delta.baselineRank} → #{delta.simulatedRank} (+{delta.rankChange})
                            </span>
                          ) : (
                            <span className="text-rose-400 font-semibold">
                              #{delta.baselineRank} → #{delta.simulatedRank} ({delta.rankChange})
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-300">
                          {delta.simulatedMean.toFixed(3)}{' '}
                          <span className="text-[10px] text-slate-500">
                            (was {delta.baselineMean.toFixed(3)})
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
              <span>Zero-State-Drift Guarantee: Offline episodes are ephemeral and do not touch production SQLite tables.</span>
              <span className="font-mono">Exploration Coefficient c = 0.65</span>
            </div>
          </div>
        )}
      </section>

      {/* Episode Ledger Table */}
      <section
        aria-label="RL Episode Ledger"
        className="rounded-xl border border-[#232B38] bg-[#11161E]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B38] px-5 py-4">
          <h2 className="font-display text-sm font-semibold text-white">
            Episode Reward Ledger
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <label htmlFor="episode-search" className="sr-only">
                Filter episodes
              </label>
              <input
                id="episode-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search mission or arm..."
                className="rounded-lg border border-[#232B38] bg-[#0D1117] py-1.5 pl-8 pr-3 text-xs text-white placeholder-slate-500 focus:border-[#E11D48] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-[#0D1117] p-1">
              {(['all', 'verified', 'blocked'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setOutcomeFilter(status)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                    outcomeFilter === status
                      ? 'bg-[#1E2633] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#232B38] bg-[#0D1117] text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Episode</th>
                <th className="px-4 py-3 font-medium">Mission</th>
                <th className="px-4 py-3 font-medium">Strategy Arm</th>
                <th className="px-4 py-3 font-medium text-right">Grounding</th>
                <th className="px-4 py-3 font-medium text-right">Determinism</th>
                <th className="px-4 py-3 font-medium text-right">Latency</th>
                <th className="px-4 py-3 font-medium text-right">Reward</th>
                <th className="px-4 py-3 font-medium">Outcome</th>
                <th className="px-4 py-3 font-medium text-right">Replay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2633]">
              {filteredEpisodes.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                    No RL episodes match the current filter.{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setOutcomeFilter('all');
                        setSearchQuery('');
                      }}
                      className="text-[#FB7185] underline"
                    >
                      Reset filters
                    </button>
                  </td>
                </tr>
              ) : (
                filteredEpisodes.map((ep) => {
                  const isReplaying = replayEpisode?.id === ep.id;
                  return (
                    <tr
                      key={ep.id}
                      className={isReplaying ? 'bg-[#E11D48]/10' : 'hover:bg-[#161C26]/70'}
                    >
                      <td className="px-4 py-3 font-mono text-slate-300">{ep.id}</td>
                      <td className="max-w-[240px] truncate px-4 py-3 font-medium text-slate-100">
                        {ep.missionTitle}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-300">
                        {ep.strategyArm}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-300">
                        +{ep.components.groundingScore.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-300">
                        +{ep.components.determinismBonus.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-400">
                        {ep.latencyMs}ms
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-white">
                        {ep.reward.toFixed(3)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            ep.outcome === 'verified'
                              ? 'text-emerald-400'
                              : ep.outcome === 'blocked'
                                ? 'text-rose-400'
                                : 'text-amber-400'
                          }
                        >
                          {ep.outcome === 'verified'
                            ? 'Verified'
                            : ep.outcome === 'blocked'
                              ? 'Blocked'
                              : 'Partial'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSelectReplayEpisode(ep.id, 1, true)}
                          className="rounded border border-[#334155] bg-[#161C26] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-[#E11D48] hover:text-white whitespace-nowrap shrink-0"
                        >
                          Replay
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

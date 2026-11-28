import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AIState, NPC } from './npc';
import { actors } from './actors';
import { Engaged } from '../core/ecs/actors';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';

// Mock BabylonJS core features to avoid complex initialization
vi.mock('../rendering/mesh-builder', () => {
    const mockPrimitive = (name: string) => ({
        name,
        position: new Vector3(),
        rotation: new Vector3(),
        parent: null,
        material: null,
        receiveShadows: false,
        dispose: vi.fn(),
        isDisposed: vi.fn().mockReturnValue(false)
    });
    return {
        MeshBuilder: {
            CreateCapsule: vi.fn((name, _options, _scene) => ({
                name,
                position: new Vector3(),
                material: null,
                metadata: null,
                dispose: vi.fn(),
                isDisposed: vi.fn().mockReturnValue(false)
            })),
            CreateBox: vi.fn((name) => mockPrimitive(name)),
            CreateCylinder: vi.fn((name) => mockPrimitive(name)),
            CreateSphere: vi.fn((name) => mockPrimitive(name)),
            CreateTorus: vi.fn((name) => mockPrimitive(name)),
        }
    };
});

vi.mock('@babylonjs/core/Materials/standardMaterial', () => {
    class MockStandardMaterial {
        diffuseColor: any = null;
        clone() {
            const mat = new MockStandardMaterial();
            mat.diffuseColor = this.diffuseColor ? { ...this.diffuseColor } : null;
            return mat;
        }
    }
    return { StandardMaterial: MockStandardMaterial };
});

vi.mock('@babylonjs/core/Physics/v2/physicsAggregate', () => {
    return {
        PhysicsAggregate: class {
            body: any = {
                setMotionType: vi.fn(),
                setMassProperties: vi.fn(),
            };
            dispose: any = vi.fn();
            constructor() {}
        }
    };
});

vi.mock('@babylonjs/core/Physics/v2/IPhysicsEnginePlugin', () => ({
    PhysicsShapeType: { SPHERE: 1, CAPSULE: 2, BOX: 3 },
    PhysicsMotionType: { DYNAMIC: 1, STATIC: 2 }
}));

vi.mock('@babylonjs/core/Maths/math.color', () => {
    class MockColor3 {
        r: number;
        g: number;
        b: number;
        constructor(r: number, g: number, b: number) {
            this.r = r;
            this.g = g;
            this.b = b;
        }
        clone() {
            return new MockColor3(this.r, this.g, this.b);
        }
        static Red() { return new MockColor3(1, 0, 0); }
        static Yellow() { return new MockColor3(1, 1, 0); }
    }
    return { Color3: MockColor3 };
});

describe('NPC', () => {
    let mockScene: any;

    beforeEach(() => {
        mockScene = {};
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    describe('Initialization', () => {
        it('should initialize with default properties', () => {
            const npc = new NPC(mockScene, new Vector3(1, 2, 3), 'test_npc');

            expect(npc.scene).toBe(mockScene);
            expect(npc.targetPosition).toBeNull();
            expect(npc.moveSpeed).toBe(2);
            expect(npc.patrolPoints).toEqual([]);
            expect(npc.currentPatrolIndex).toBe(0);
            expect(npc.waitTime).toBe(0);

            expect(npc.health).toBe(100);
            expect(npc.maxHealth).toBe(100);
            expect(npc.isDead).toBe(false);

            expect(npc.isAggressive).toBe(false);
            expect(npc.aggroRange).toBe(12);
            expect(npc.attackRange).toBe(2.5);
            expect(npc.attackEngageRangeMultiplier).toBe(0.9);
            expect(npc.attackDisengageRangeMultiplier).toBe(1.15);
            expect(npc.attackWindup).toBe(0.35);
            expect(npc.attackDamage).toBe(5);
            expect(npc.attackTimer).toBe(0);
            expect(npc.attackCooldown).toBe(2);
            expect(npc.isAttackTelegraphing).toBe(false);
            expect(npc.attackTelegraphTimer).toBe(0);
            expect(npc.dodgeWindowRangeMultiplier).toBe(0.7);
            expect(npc.strafeDirection).toBe(0);
            expect(npc.strafeTimer).toBe(0);
            expect(npc.strafeSpeedMultiplier).toBe(0.65);
            expect(npc.movementResponsiveness).toBe(8);
            expect(npc.xpReward).toBe(25);
        });

        it('should create mesh and physics aggregate correctly', () => {
            const npc = new NPC(mockScene, new Vector3(1, 2, 3), 'test_npc');

            expect(npc.mesh).toBeDefined();
            expect(npc.physicsAggregate).toBeDefined();

            // Verify mesh properties
            expect(npc.mesh.position).toEqual(new Vector3(1, 2, 3));
            expect(npc.mesh.material).toBeDefined();
            const mat = npc.mesh.material as any;
            expect(mat.diffuseColor.r).toBeCloseTo(0.82);
            expect(mat.diffuseColor.g).toBeCloseTo(0.64);
            expect(mat.diffuseColor.b).toBeCloseTo(0.38);

            // Verify physics properties
            expect(npc.physicsAggregate.body.setMotionType).toHaveBeenCalledWith(PhysicsMotionType.DYNAMIC);
            expect(npc.physicsAggregate.body.setMassProperties).toHaveBeenCalledWith({ inertia: new Vector3(0, 0, 0) });
        });

        it('should set interaction metadata correctly', () => {
            const npc = new NPC(mockScene, new Vector3(1, 2, 3), 'test_npc');

            expect(npc.mesh.metadata).toEqual({ type: 'npc', npc: npc });
        });
    });

    describe('Logic', () => {
        let npc: NPC;

        beforeEach(() => {
            npc = new NPC(mockScene, new Vector3(0, 0, 0), 'test_npc');
        });

        it('fighting AI states tag the actor Engaged', () => {
            expect(actors.has(npc.actorId, Engaged)).toBe(false);
            npc.aiState = AIState.CHASE;
            expect(actors.has(npc.actorId, Engaged)).toBe(true);
            expect(actors.bodies([Engaged])).toContain(npc);
            npc.aiState = AIState.RETURN;
            expect(actors.has(npc.actorId, Engaged)).toBe(false);
        });

        it('should take damage and not die if health is > 0', () => {
            npc.takeDamage(10);

            expect(npc.health).toBe(90);
            expect(npc.isDead).toBe(false);
        });

        it('remembers what it was doing when it died (its state resets to IDLE)', () => {
            npc.aiState = AIState.ATTACK;
            npc.takeDamage(1000);
            expect(npc.aiState).toBe(AIState.IDLE);
            expect(npc.stateAtDeath).toBe(AIState.ATTACK);
        });

        it('a blow breaks a Calm and provokes the one calmed', () => {
            npc.pacifiedTimer = 15;
            npc.provoked = false;
            npc.takeDamage(5);
            expect(npc.pacifiedTimer).toBe(0);
            expect(npc.provoked).toBe(true);
        });

        it('should flash red when taking damage', () => {
            npc.takeDamage(10);

            const mat = npc.mesh.material as any;
            expect(mat.diffuseColor.r).toBe(1);
            expect(mat.diffuseColor.g).toBe(0);
            expect(mat.diffuseColor.b).toBe(0);

            // Fast forward time to pass the 150ms timeout
            vi.advanceTimersByTime(150);

            // Should be back to base color (warm skin tone)
            expect(mat.diffuseColor.r).toBeCloseTo(0.82);
            expect(mat.diffuseColor.g).toBeCloseTo(0.64);
            expect(mat.diffuseColor.b).toBeCloseTo(0.38);
        });

        it('should die when health reaches 0', () => {
            npc.isAggressive = true;
            npc.takeDamage(100);

            expect(npc.health).toBe(0);
            expect(npc.isDead).toBe(true);
            expect(npc.isAggressive).toBe(false);

            // _die behavior checks
            const mat = npc.mesh.material as any;
            expect(mat.diffuseColor.r).toBe(0.3);
            expect(mat.diffuseColor.g).toBe(0.3);
            expect(mat.diffuseColor.b).toBe(0.3);

            expect(npc.physicsAggregate.body.setMotionType).toHaveBeenCalledWith(PhysicsMotionType.STATIC);
            expect(npc.mesh.metadata).toBeNull();
        });

        it('should not take damage if already dead', () => {
            npc.takeDamage(100); // kill the NPC
            expect(npc.health).toBe(0);
            expect(npc.isDead).toBe(true);

            npc.takeDamage(10); // hit again
            expect(npc.health).toBe(0);
        });

        it('health should not go below zero', () => {
            npc.takeDamage(150);
            expect(npc.health).toBe(0);
        });
    });

    describe('Role visuals', () => {
        const colorOf = (name: string) => {
            const n = new NPC(mockScene, new Vector3(0, 0, 0), name);
            return (n.mesh.material as any).diffuseColor;
        };

        it('bandits render crimson, distinct from villagers', () => {
            const bandit = colorOf('Bandit_12');
            expect(bandit.r).toBeCloseTo(0.45);
            expect(bandit.g).toBeCloseTo(0.10);
            expect(bandit.b).toBeCloseTo(0.10);
            const villager = colorOf('Villager_3');
            expect(villager.r).toBeCloseTo(0.82);
        });

        it('archers render forest green (ranged role reads first)', () => {
            const archer = colorOf('Bandit Archer_7');
            expect(archer.r).toBeCloseTo(0.16);
            expect(archer.g).toBeCloseTo(0.35);
            expect(archer.b).toBeCloseTo(0.16);
        });

        it('bandit chiefs still render as bosses', () => {
            const chief = colorOf('Bandit Chief_9');
            expect(chief.r).toBeCloseTo(0.10);
            expect(chief.g).toBeCloseTo(0.08);
            expect(chief.b).toBeCloseTo(0.06);
        });
    });
});

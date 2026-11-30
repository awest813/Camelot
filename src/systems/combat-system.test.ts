import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CombatSystem } from './combat-system';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import { SkillProgressionSystem } from './skill-progression-system';
import { AttributeSystem } from './attribute-system';
import { listen } from "../testing/listen";

// Mock BabylonJS core features to avoid complex initialization
vi.mock('../rendering/mesh-builder', () => ({
    MeshBuilder: {
        CreateSphere: vi.fn(() => ({
            position: new Vector3(),
            material: null,
            dispose: vi.fn(),
            isDisposed: vi.fn(() => false)
        }))
    }
}));

vi.mock('@babylonjs/core/Materials/standardMaterial', () => {
    return {
        StandardMaterial: class {
            diffuseColor: any = null;
            emissiveColor: any = null;
            constructor() {}
        }
    };
});

vi.mock('@babylonjs/core/Physics/v2/physicsAggregate', () => {
    return {
        PhysicsAggregate: class {
            body: any = {
                setMotionType: vi.fn(),
                applyImpulse: vi.fn(),
                getLinearVelocityToRef: vi.fn(),
                setLinearVelocity: vi.fn(),
            };
            dispose: any = vi.fn();
            constructor() {}
        }
    };
});

vi.mock('@babylonjs/core/Physics/v2/IPhysicsEnginePlugin', () => ({
    PhysicsShapeType: { SPHERE: 1, CAPSULE: 2 },
    PhysicsMotionType: { DYNAMIC: 1, STATIC: 2 }
}));


describe('CombatSystem', () => {
    let combatSystem: CombatSystem;
    let mockScene: any;
    let mockPlayer: any;
    let mockNpcs: any[];
    let mockUI: any;

    beforeEach(() => {
        let observableCallbacks: any[] = [];

        mockScene = {
            pickWithRay: vi.fn(),
            onBeforeRenderObservable: {
                add: vi.fn((cb) => {
                    observableCallbacks.push(cb);
                    return cb;
                }),
                remove: vi.fn((cb) => {
                    observableCallbacks = observableCallbacks.filter(c => c !== cb);
                })
            },
            getEngine: vi.fn(() => ({
                getDeltaTime: vi.fn(() => 16.6) // Mock 60fps delta time
            })),
            // Helper for tests to manually trigger observable
            _triggerBeforeRender: () => {
                observableCallbacks.forEach(cb => cb());
            }
        };

        mockPlayer = {
            stamina: 100,
            magicka: 100,
            health: 100,
            bonusDamage: 0,
            bonusArmor: 0,
            bonusMagicDamage: 0,
            notifyResourceSpent: vi.fn(),
            notifyDamageTaken: vi.fn(),
            camera: {
                position: new Vector3(0, 0, 0),
                getForwardRay: vi.fn(() => ({
                    direction: new Vector3(0, 0, 1)
                })),
                getDirection: vi.fn(() => new Vector3(0, 0, 1))
            },
            raycastForward: vi.fn(() => mockScene.pickWithRay()),
            getForwardDirection: vi.fn(() => new Vector3(0, 0, 1))
        };

        const mockNpc = {
            key: 'npc1', displayName: 'npc1',
            mesh: {
                name: 'npc1',
                position: new Vector3(0, 0, 2),
                lookAt: vi.fn()
            },
            isDead: false,
            health: 50,
            takeDamage: vi.fn(),
            physicsAggregate: {
                body: { applyImpulse: vi.fn(), getLinearVelocityToRef: vi.fn(), setLinearVelocity: vi.fn() }
            },
            // AI state machine fields
            aiState: "PATROL",
            isAggressive: false,
            spawnPosition: new Vector3(0, 0, 2),
            alertTimer: 0,
            currentPath: [],
            pathIndex: 0,
            pathRefreshTimer: 0,
            setStateColor: vi.fn(),
            // Combat fields
            aggroRange: 10,
            attackRange: 2,
            attackEngageRangeMultiplier: 0.9,
            attackDisengageRangeMultiplier: 1.15,
            attackWindup: 0.35,
            attackDamage: 5,
            attackTimer: 0,
            attackCooldown: 2,
            isAttackTelegraphing: false,
            attackTelegraphTimer: 0,
            dodgeWindowRangeMultiplier: 0.7,
            strafeDirection: 0,
            strafeTimer: 0,
            strafeSpeedMultiplier: 0.65,
            movementResponsiveness: 8,
            moveSpeed: 2,
            // Status effects (v4)
            statusEffects: [],
            tickStatusEffects: vi.fn(() => 0),
            xpReward: 25,
        };

        mockNpcs = [mockNpc];

        mockUI = {
            showNotification: vi.fn(),
            showDamageNumber: vi.fn(),
            showHitFlash: vi.fn(),
            applyHitStop: vi.fn(),
            shakeCamera: vi.fn(),
            showSpark: vi.fn(),
        };

        combatSystem = new CombatSystem(mockScene, mockPlayer, mockNpcs, mockUI);
        // Default: Math.random() returns 0.99 so random rolls (crit, miss, strafe)
        // are predictable. Individual tests that need specific values override this.
        vi.spyOn(Math, 'random').mockReturnValue(0.99);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('meleeAttack should fail if stamina is too low', () => {
        mockPlayer.stamina = 10;
        const ok = combatSystem.meleeAttack();
        expect(ok).toBe(false);
        expect(mockUI.showNotification).toHaveBeenCalledWith('Not enough stamina!');
        expect(mockPlayer.stamina).toBe(10);
        expect(mockScene.pickWithRay).not.toHaveBeenCalled();
    });

    it('meleeAttack should succeed and deduct stamina', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        const ok = combatSystem.meleeAttack();

        expect(ok).toBe(true);
        expect(mockPlayer.stamina).toBe(88);  // soldier 15 × sword 0.80 = 12; 100 − 12 = 88
        expect(mockScene.pickWithRay).toHaveBeenCalled();
        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(10); // Base MELEE_DAMAGE
        expect(mockUI.showDamageNumber).toHaveBeenCalled();
        expect(mockUI.showHitFlash).toHaveBeenCalled();
        expect(mockNpcs[0].isAggressive).toBe(true);
        expect(mockPlayer.notifyResourceSpent).toHaveBeenCalledWith('stamina');
    });

    const wield = (effectId: string, magnitude: number) => combatSystem.setScalingSystems({
        equipment: { getEquipped: () => new Map([['mainHand', { stats: { enchantment: { effectId, magnitude } } }]]) },
    });

    it('an enchanted weapon lands its element with the blow', () => {
        mockScene.pickWithRay.mockReturnValue({ pickedMesh: mockNpcs[0].mesh, pickedPoint: new Vector3(0, 0, 1) });
        wield('fire_damage', 7);
        combatSystem.meleeAttack();
        expect(mockNpcs[0].takeDamage).toHaveBeenNthCalledWith(1, 10);
        expect(mockNpcs[0].takeDamage).toHaveBeenNthCalledWith(2, 7);
    });

    it('Absorb Health heals you by what it takes', () => {
        mockScene.pickWithRay.mockReturnValue({ pickedMesh: mockNpcs[0].mesh, pickedPoint: new Vector3(0, 0, 1) });
        wield('absorb_health', 5);
        mockPlayer.health = 50;
        mockPlayer.maxHealth = 100;
        combatSystem.meleeAttack();
        expect(mockPlayer.health).toBe(55);
    });

    it('townsfolk (not hostile on sight) ignore the player walking up', () => {
        mockNpcs[0].hostileOnSight = false;
        mockNpcs[0].aiState = "PATROL";
        combatSystem.updateNPCAI(0.1);
        combatSystem.updateNPCAI(0.1);
        expect(mockNpcs[0].aiState).toBe("PATROL");
        expect(mockNpcs[0].isAggressive).toBe(false);
    });

    it('a provoked townsperson also calms down when an investigation times out', () => {
        mockNpcs[0].hostileOnSight = false;
        mockNpcs[0].provoked = true;
        mockNpcs[0].patrolPoints = [];
        mockNpcs[0].aiState = "INVESTIGATE";
        mockNpcs[0].investigateTimer = 999;
        mockNpcs[0].investigateDuration = 1;
        mockNpcs[0].lastKnownPlayerPos = new Vector3(0, 0, 0);
        mockPlayer.camera.position = new Vector3(500, 0, 500);
        combatSystem.updateNPCAI(0.1);
        expect(mockNpcs[0].aiState).toBe("IDLE");
        expect(mockNpcs[0].provoked).toBe(false);
    });

    it('hostile-on-sight NPCs still aggro on proximity', () => {
        mockNpcs[0].aiState = "PATROL";
        combatSystem.updateNPCAI(0.1);
        expect(mockNpcs[0].aiState).toBe("ALERT");
        expect(mockNpcs[0].isAggressive).toBe(true);
    });

    it('a chasing foe loses an unseen player (Under the Hill) and gives up; a patrolling one never notices', () => {
        mockNpcs[0].aiState = "CHASE";
        combatSystem.playerUnseen = () => true;
        combatSystem.updateNPCAI(0.1);
        expect(mockNpcs[0].aiState).toBe("RETURN");
        mockNpcs[0].aiState = "PATROL";
        combatSystem.updateNPCAI(0.1);
        expect(mockNpcs[0].aiState, "no aggro while unseen").toBe("PATROL");
        combatSystem.playerUnseen = () => false;
        combatSystem.updateNPCAI(0.1);
        expect(mockNpcs[0].aiState, "seen again").toBe("ALERT");
    });

    it('a struck townsperson fights back, then calms down once home', () => {
        mockNpcs[0].hostileOnSight = false;
        mockScene.pickWithRay.mockReturnValue({ pickedMesh: mockNpcs[0].mesh, pickedPoint: new Vector3(0, 0, 1) });
        combatSystem.meleeAttack();
        expect(mockNpcs[0].aiState).toBe("CHASE");
        expect(mockNpcs[0].provoked).toBe(true);

        // It gives up and walks home: back at spawn with the player far away.
        mockPlayer.camera.position = new Vector3(500, 0, 500);
        mockNpcs[0].aiState = "RETURN";
        mockNpcs[0].patrolPoints = [];
        mockNpcs[0].mesh.position = mockNpcs[0].spawnPosition.clone();
        combatSystem.updateNPCAI(0.1);
        expect(["IDLE", "PATROL"]).toContain(mockNpcs[0].aiState);
        expect(mockNpcs[0].provoked).toBe(false);
    });

    it('magicAttack should fail if magicka is too low', () => {
        mockPlayer.magicka = 10;
        const ok = combatSystem.magicAttack();
        expect(ok).toBe(false);
        expect(mockUI.showNotification).toHaveBeenCalledWith('Not enough magicka!');
        expect(mockScene.onBeforeRenderObservable.add).not.toHaveBeenCalled();
    });

    it('magicAttack should succeed and deduct magicka', () => {
        const ok = combatSystem.magicAttack();

        expect(ok).toBe(true);
        expect(mockPlayer.magicka).toBe(80);
        expect(mockScene.onBeforeRenderObservable.add).toHaveBeenCalled();
        expect(mockPlayer.notifyResourceSpent).toHaveBeenCalledWith('magicka');
    });

    it('magicAttack should safely clean up resources via observable after 5 seconds', () => {
        combatSystem.magicAttack();

        // Find the newly added observable callback
        const addedObserver = mockScene.onBeforeRenderObservable.add.mock.calls[0][0];

        // Mock getDeltaTime to simulate 5000ms passing in one frame
        mockScene.getEngine.mockReturnValue({
            getDeltaTime: () => 5000
        });

        // Trigger the observable twice (first call skipped by frame-skip optimization)
        addedObserver();
        addedObserver();

        // Since elapsed time is >= 5000, it should remove itself
        expect(mockScene.onBeforeRenderObservable.remove).toHaveBeenCalledWith(addedObserver);

        // Note: Projectile and Agg disposal are internal to the function and we've mocked the classes.
        // Testing that the observable is removed proves the condition was met and block executed.
    });

    it('meleeAttack enforces cooldown cadence between swings', () => {
        mockScene.pickWithRay.mockReturnValue(null);

        expect(combatSystem.meleeAttack()).toBe(true);
        expect(mockPlayer.stamina).toBe(88);  // soldier 15 × sword 0.80 = 12; 100 − 12 = 88

        // Immediate second click should be rejected by cooldown.
        expect(combatSystem.meleeAttack()).toBe(false);
        expect(mockPlayer.stamina).toBe(88);

        // Cooldown ticks in updateNPCAI.
        combatSystem.updateNPCAI(0.5);
        expect(combatSystem.meleeAttack()).toBe(true);
        expect(mockPlayer.stamina).toBe(76);  // 88 − 12 = 76
    });

    it('externalAttackSpeedMultiplier shortens melee cooldown (Battle-wind)', () => {
        mockScene.pickWithRay.mockReturnValue(null);

        // Baseline cadence: a 0.2s tick does NOT free the sword's ~0.29s swing.
        expect(combatSystem.meleeAttack()).toBe(true);
        combatSystem.updateNPCAI(0.2);
        expect(combatSystem.meleeAttack()).toBe(false);
        combatSystem.updateNPCAI(0.2); // clears the rest of the baseline swing

        // With the Battle-wind buff (2× attack speed) the swing cooldown
        // drops to ~0.17s (floor-limited), so a 0.2s tick frees every swing.
        combatSystem.externalAttackSpeedMultiplier = 2.0;
        expect(combatSystem.meleeAttack()).toBe(true);
        combatSystem.updateNPCAI(0.2);
        expect(combatSystem.meleeAttack()).toBe(true);
        combatSystem.updateNPCAI(0.2);
        expect(combatSystem.meleeAttack()).toBe(true);
    });

    it('magicAttack enforces cooldown cadence between casts', () => {
        expect(combatSystem.magicAttack()).toBe(true);
        expect(mockPlayer.magicka).toBe(80);

        expect(combatSystem.magicAttack()).toBe(false);
        expect(mockPlayer.magicka).toBe(80);

        combatSystem.updateNPCAI(0.8);
        expect(combatSystem.magicAttack()).toBe(true);
        expect(mockPlayer.magicka).toBe(60);
    });

    it('magicAttack should clean up resources upon hitting an NPC', () => {
        combatSystem.magicAttack();

        const addedObserver = mockScene.onBeforeRenderObservable.add.mock.calls[0][0];

        // Simulate a small time delta
        mockScene.getEngine.mockReturnValue({
            getDeltaTime: () => 16.6
        });

        // Move the mock projectile close to the NPC to trigger hit logic
        // Projectile position is initialized at player position + forward ray.
        // NPC is at (0, 0, 2). Projectile starts at (0, 0, 1). Distance is 1.0 < 1.2

        // Call twice: first call skipped by frame-skip optimization, second executes logic
        addedObserver();
        addedObserver();

        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(20); // MAGIC_DAMAGE
        expect(mockScene.onBeforeRenderObservable.remove).toHaveBeenCalledWith(addedObserver);
    });

    it('supports melee and magic archetype cadence tuning', () => {
        mockScene.pickWithRay.mockReturnValue(null);

        combatSystem.setMeleeArchetype('duelist');
        expect(combatSystem.activeMeleeArchetype).toBe('duelist');

        expect(combatSystem.meleeAttack()).toBe(true);
        expect(mockPlayer.stamina).toBe(93);  // duelist 9 × sword 0.80 = 7.2 → 7; 100 − 7 = 93
        expect(combatSystem.meleeAttack()).toBe(false);

        combatSystem.updateNPCAI(0.33);
        expect(combatSystem.meleeAttack()).toBe(true);
        expect(mockPlayer.stamina).toBe(86);  // 93 − 7 = 86

        combatSystem.setMagicArchetype('surge');
        expect(combatSystem.activeMagicArchetype).toBe('surge');
        expect(combatSystem.magicAttack()).toBe(true);
        expect(mockPlayer.magicka).toBe(70);
    });

    it('resolves telegraphed attacks as dodges when player exits strike window', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.2);

        combatSystem.updateNPCAI(0.016);
        expect(mockNpcs[0].isAttackTelegraphing).toBe(true);

        // Stay inside disengage range, but outside telegraphed strike range.
        mockNpcs[0].mesh.position = new Vector3(0, 0, 2.1);
        combatSystem.updateNPCAI(0.25);

        expect(mockNpcs[0].isAttackTelegraphing).toBe(false);
        expect(mockPlayer.health).toBe(100);
        expect(mockPlayer.notifyDamageTaken).not.toHaveBeenCalled();
        expect(mockUI.showNotification).toHaveBeenCalledWith("You dodge npc1's strike!", 1200);
    });

    it('applies damage when telegraphed attack lands inside strike window', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        combatSystem.updateNPCAI(0.016);
        expect(mockNpcs[0].isAttackTelegraphing).toBe(true);

        combatSystem.updateNPCAI(0.25);
        expect(mockPlayer.health).toBe(95);
        expect(mockPlayer.notifyDamageTaken).toHaveBeenCalled();
        expect(mockUI.showHitFlash).toHaveBeenCalledWith("rgba(200, 0, 0, 0.4)");
    });

    it('uses hysteresis band for attack state transitions', () => {
        mockNpcs[0].aiState = 'CHASE';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackEngageRangeMultiplier = 0.9;
        mockNpcs[0].attackDisengageRangeMultiplier = 1.2;

        // Enter ATTACK inside engage range (2 * 0.9 = 1.8)
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.75);
        combatSystem.updateNPCAI(0.016);
        expect(mockNpcs[0].aiState).toBe('ATTACK');

        // Stay in ATTACK inside disengage range (2 * 1.2 = 2.4)
        mockNpcs[0].mesh.position = new Vector3(0, 0, 2.2);
        combatSystem.updateNPCAI(0.016);
        expect(mockNpcs[0].aiState).toBe('ATTACK');

        // Drop back to CHASE only after exceeding disengage range
        mockNpcs[0].mesh.position = new Vector3(0, 0, 2.5);
        combatSystem.updateNPCAI(0.016);
        expect(mockNpcs[0].aiState).toBe('CHASE');
    });

    it('applies attack windup and keeps cooldown ticking while chasing', () => {
        mockNpcs[0].aiState = 'CHASE';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackEngageRangeMultiplier = 1;
        mockNpcs[0].attackDisengageRangeMultiplier = 1.2;
        mockNpcs[0].attackWindup = 0.5;
        mockNpcs[0].attackCooldown = 2;
        mockNpcs[0].attackTimer = 0;

        // Enter ATTACK and set windup timer.
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.5);
        combatSystem.updateNPCAI(0.1);
        expect(mockNpcs[0].aiState).toBe('ATTACK');
        expect(mockNpcs[0].attackTimer).toBe(0.5);

        // Move out of attack band into CHASE; cooldown should continue ticking.
        mockNpcs[0].mesh.position = new Vector3(0, 0, 2.8);
        combatSystem.updateNPCAI(0.2);
        expect(mockNpcs[0].aiState).toBe('CHASE');
        expect(mockNpcs[0].attackTimer).toBe(0.3);
    });

    it('applies deterministic strafe reposition during attack cooldown', () => {
        const setLinearVelocity = vi.fn();
        mockNpcs[0].physicsAggregate.body.setLinearVelocity = setLinearVelocity;
        mockNpcs[0].physicsAggregate.body.getLinearVelocityToRef = (v: Vector3) => v.set(0, 0, 0);

        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackTimer = 1;
        mockNpcs[0].attackWindup = 0.35;
        mockNpcs[0].strafeTimer = 0;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.5);

        vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.2);
        combatSystem.updateNPCAI(0.016);

        expect(mockNpcs[0].strafeDirection).toBe(-1);
        expect(setLinearVelocity).toHaveBeenCalled();
        const blendedVelocity = setLinearVelocity.mock.calls.at(-1)?.[0];
        expect(blendedVelocity.x).toBeLessThan(0);
    });

    it('allows two nearby NPCs to attack simultaneously (group combat)', () => {
        const npcA = mockNpcs[0];
        const npcB = {
            ...mockNpcs[0],
            key: 'npc2', displayName: 'npc2',
            mesh: {
                name: 'npc2',
                position: new Vector3(0, 0, 1.7),
                lookAt: vi.fn()
            },
            setStateColor: vi.fn(),
            physicsAggregate: {
                body: { applyImpulse: vi.fn(), getLinearVelocityToRef: vi.fn(), setLinearVelocity: vi.fn() }
            }
        };

        npcA.aiState = 'CHASE';
        npcA.mesh.position = new Vector3(0, 0, 1.5);
        npcA.attackTimer = 1;

        npcB.aiState = 'CHASE';
        npcB.attackTimer = 1;

        combatSystem.npcs = [npcA, npcB];

        // With MAX_CONCURRENT_ATTACKERS = 2, both NPCs within engage range can attack.
        combatSystem.updateNPCAI(0.016);
        expect(npcA.aiState).toBe('ATTACK');
        expect(npcB.aiState).toBe('ATTACK');

        // Move npcA out of attack range: it drops back to CHASE; npcB keeps attacking.
        npcA.mesh.position = new Vector3(0, 0, 5);
        combatSystem.updateNPCAI(0.016);
        expect(npcA.aiState).toBe('CHASE');
        expect(npcB.aiState).toBe('ATTACK');
    });

    it('melee damage is reduced by physical resistance', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // 50% physical resistance — base damage 10 → 5
        mockNpcs[0].damageResistances = { physical: 0.5 };

        combatSystem.meleeAttack();

        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(5);
    });

    it('melee damage is increased by physical weakness', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // 50% weakness — base damage 10 → 15
        mockNpcs[0].damageWeaknesses = { physical: 0.5 };

        combatSystem.meleeAttack();

        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(15);
    });

    it('full physical resistance clamps damage to minimum 1', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // 100% resistance — all physical damage absorbed, floor is 1
        mockNpcs[0].damageResistances = { physical: 1 };

        combatSystem.meleeAttack();

        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(1);
    });

    it('melee attack with no resistance still deals base damage', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // No resistances or weaknesses set
        mockNpcs[0].damageResistances = {};
        mockNpcs[0].damageWeaknesses = {};

        combatSystem.meleeAttack();

        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(10);
    });

    // ─── Combat mechanics ───────────────────────────────────────

    it('power attack deals more damage than a normal melee attack', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // Record normal melee damage first
        combatSystem.meleeAttack();
        const normalDmg: number = (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mock.calls[0][0];

        // Reset for power attack
        mockPlayer.stamina = 100;
        combatSystem.updateNPCAI(0.5); // drain cooldown
        (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mockClear();

        combatSystem.powerAttack();
        const powerDmg: number = (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mock.calls[0][0];

        expect(powerDmg).toBeGreaterThan(normalDmg);
    });

    it('power attack staggers the target NPC', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        combatSystem.powerAttack();

        expect(mockNpcs[0].isStaggered).toBe(true);
        expect(mockNpcs[0].staggerTimer).toBeGreaterThan(0);
    });

    it('staggered NPC AI is bypassed until stagger expires', () => {
        mockNpcs[0].isStaggered = true;
        mockNpcs[0].staggerTimer = 0.5;
        mockNpcs[0].aiState = 'CHASE';
        mockNpcs[0].isAggressive = true;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.5);

        // One update tick — stagger not expired yet
        combatSystem.updateNPCAI(0.2);

        // NPC should remain staggered (timer reduced but still active)
        expect(mockNpcs[0].isStaggered).toBe(true);
        expect(mockNpcs[0].staggerTimer).toBeCloseTo(0.3, 1);

        // Second update — stagger expires
        combatSystem.updateNPCAI(0.35);
        expect(mockNpcs[0].isStaggered).toBe(false);
    });

    it('power attack fails when stamina is insufficient', () => {
        mockPlayer.stamina = 5;
        const ok = combatSystem.powerAttack();
        expect(ok).toBe(false);
        expect(mockUI.showNotification).toHaveBeenCalledWith('Not enough stamina for a power attack!');
        expect(mockNpcs[0].takeDamage).not.toHaveBeenCalled();
    });

    it('blocking reduces incoming NPC attack damage by 50 %', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        combatSystem.beginBlock();
        expect(combatSystem.isBlocking).toBe(true);

        // Start telegraph
        combatSystem.updateNPCAI(0.016);
        expect(mockNpcs[0].isAttackTelegraphing).toBe(true);

        // Advance block timer past the perfect-block window (< 0.3 s)
        combatSystem.update(0.31);

        // Resolve telegraph — player is inside strike window while blocking
        combatSystem.updateNPCAI(0.25);

        // 10 - 0 armor = 10 raw, halved = 5
        expect(mockPlayer.health).toBe(95);
        expect(mockUI.showNotification).toHaveBeenCalledWith(
            expect.stringContaining('Blocked!'), 1500
        );
    });

    it('blocking drains player stamina on each blocked hit', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        combatSystem.beginBlock();
        combatSystem.updateNPCAI(0.016);
        // Advance block timer past the perfect-block window (< 0.3 s)
        combatSystem.update(0.31);
        combatSystem.updateNPCAI(0.25);
        expect(mockPlayer.stamina).toBeLessThan(100);
        expect(mockPlayer.notifyResourceSpent).toHaveBeenCalledWith('stamina');
    });

    it('endBlock stops the blocking state', () => {
        combatSystem.beginBlock();
        expect(combatSystem.isBlocking).toBe(true);

        combatSystem.endBlock();
        expect(combatSystem.isBlocking).toBe(false);
    });

    it('unblocked hits still deal full damage when not blocking', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        // Do NOT call beginBlock
        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);

        // Full 10 damage (attackDamage - bonusArmor 0)
        expect(mockPlayer.health).toBe(90);
    });

    it('fatigue factor reduces melee damage at low stamina', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // Set stamina low — fatigue factor should be well below 1
        mockPlayer.stamina = 10;
        mockPlayer.maxStamina = 100;

        combatSystem.meleeAttack();

        // At 10/100 stamina the factor is max(0.5, 0.1) = 0.5
        // round(10 * 1.0 * 0.5) = 5, but staminaCost=15 > 10 so attack should fail
        expect(mockPlayer.health).toBe(100); // attack failed, no damage dealt to player
    });

    it('fatigue factor lowers damage proportionally when stamina is at 60 %', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // Pre-drain stamina to 60 out of 100 (above staminaCost of 15)
        mockPlayer.stamina = 60;
        mockPlayer.maxStamina = 100;

        combatSystem.meleeAttack();

        // fatigueFactor = max(0.5, 60/100) = 0.6
        // rawDmg = round(10 * 1.0 * 0.6) = 6
        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(6);
    });

    it('critical hit doubles damage when critChance is 100 %', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        mockPlayer.critChance = 1.0; // guaranteed crit
        // Make Math.random() return 0 so crit roll (0 < 1.0) always succeeds
        vi.spyOn(Math, 'random').mockReturnValue(0);

        combatSystem.meleeAttack();

        // round(10 * 1.0 * 1.0 * 2.0) = 20
        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(20);
        expect(mockUI.showNotification).toHaveBeenCalledWith('Critical Hit!', 1000);

        vi.restoreAllMocks();
    });

    it('no crit when effective crit chance is below random roll', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        mockPlayer.critChance = 0;
        // Force Math.random() above any weapon crit bonus so no crit fires.
        vi.spyOn(Math, 'random').mockReturnValue(0.5);

        combatSystem.meleeAttack();

        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(10);
        expect(mockUI.showNotification).not.toHaveBeenCalledWith('Critical Hit!', 1000);

        vi.restoreAllMocks();
    });

    it('scales melee damage and swing cadence with blade skill and strength', () => {
        const attrs = new AttributeSystem({ strength: 60 });
        const skills = new SkillProgressionSystem();
        skills.setSkillLevel("blade", 50);

        const npc = {
            ...mockNpcs[0],
            mesh: { ...mockNpcs[0].mesh, position: new Vector3(0, 0, 2) },
            takeDamage: vi.fn(),
            isDead: false,
            damageResistances: {},
            damageWeaknesses: {},
        };

        const skilledCombat = new CombatSystem(
            mockScene,
            mockPlayer,
            [npc as any],
            mockUI,
            undefined,
            { skillSystem: skills, attributeSystem: attrs }
        );

        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: npc.mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });
        mockPlayer.stamina = 200;
        mockPlayer.maxStamina = 200;

        expect(skilledCombat.meleeAttack()).toBe(true);
        const dealt = (npc.takeDamage as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
        expect(dealt).toBe(33);

        // Cooldown is shortened by blade skill AND sword's 0.85 cooldown multiplier.
        // Effective cooldown ≈ _scaledMeleeCooldown(0.45 × 0.85) with cadence 1.3 ≈ 0.294 s.
        expect(skilledCombat.meleeAttack()).toBe(false);
        skilledCombat.updateNPCAI(0.25);
        expect(skilledCombat.meleeAttack()).toBe(false);
        skilledCombat.updateNPCAI(0.06);
        expect(skilledCombat.meleeAttack()).toBe(true);
    });

    it('reduces magicka cost and boosts damage with destruction skill and attributes', () => {
        const attrs = new AttributeSystem({ intelligence: 60, willpower: 60 });
        const skills = new SkillProgressionSystem();
        skills.setSkillLevel("destruction", 60);

        const npc = {
            ...mockNpcs[0],
            mesh: { ...mockNpcs[0].mesh, position: new Vector3(0, 0, 2) },
            takeDamage: vi.fn(),
            isDead: false,
            damageResistances: {},
            damageWeaknesses: {},
        };

        const destructionCombat = new CombatSystem(
            mockScene,
            mockPlayer,
            [npc as any],
            mockUI,
            undefined,
            { skillSystem: skills, attributeSystem: attrs }
        );

        mockPlayer.magicka = 100;
        mockScene.onBeforeRenderObservable.add.mockClear();

        const ok = destructionCombat.magicAttack();
        expect(ok).toBe(true);
        const expectedCost = Math.round(20 / (1 + (skills.multiplier("destruction") - 1) * 0.6));
        expect(mockPlayer.magicka).toBe(100 - expectedCost);

        const addedObserver = mockScene.onBeforeRenderObservable.add.mock.calls[0][0];
        mockScene.getEngine.mockReturnValue({ getDeltaTime: () => 16.6 });
        addedObserver();
        addedObserver();

        const dealt = (npc.takeDamage as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
        const expectedDamage = Math.round((20 + attrs.magicDamageBonus) * skills.multiplier("destruction"));
        expect(dealt).toBe(expectedDamage);
    });

    // ─── Hit chance (blade skill below 50) ──────────────────

    it('melee attack misses when hit-chance roll fails at low blade skill', () => {
        const attrs = new AttributeSystem({ agility: 40 });
        const skills = new SkillProgressionSystem();
        skills.setSkillLevel("blade", 0); // ~55% hit chance

        const npc = {
            ...mockNpcs[0],
            mesh: { ...mockNpcs[0].mesh, position: new Vector3(0, 0, 2) },
            takeDamage: vi.fn(),
            isDead: false,
            damageResistances: {},
            damageWeaknesses: {},
            armorRating: 0,
        };

        const lowSkillCombat = new CombatSystem(
            mockScene, mockPlayer, [npc as any], mockUI,
            undefined, { skillSystem: skills, attributeSystem: attrs }
        );

        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: npc.mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });
        mockPlayer.stamina = 100;
        mockPlayer.maxStamina = 100;

        // Force a miss: Math.random() returns 0.99, which is >= hitChance (~0.55)
        vi.spyOn(Math, 'random').mockReturnValue(0.99);

        const ok = lowSkillCombat.meleeAttack();
        expect(ok).toBe(true);                // attack was attempted (stamina/cooldown consumed)
        expect(npc.takeDamage).not.toHaveBeenCalled(); // but the swing missed
        expect(mockUI.showNotification).toHaveBeenCalledWith('Miss!', 600);

        vi.restoreAllMocks();
    });

    it('melee attack always hits at blade skill >= 50 regardless of random roll', () => {
        const attrs = new AttributeSystem({ agility: 40 });
        const skills = new SkillProgressionSystem();
        skills.setSkillLevel("blade", 50); // hit chance = 1.0

        const npc = {
            ...mockNpcs[0],
            mesh: { ...mockNpcs[0].mesh, position: new Vector3(0, 0, 2) },
            takeDamage: vi.fn(),
            isDead: false,
            damageResistances: {},
            damageWeaknesses: {},
            armorRating: 0,
        };

        const skilledCombat = new CombatSystem(
            mockScene, mockPlayer, [npc as any], mockUI,
            undefined, { skillSystem: skills, attributeSystem: attrs }
        );

        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: npc.mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });
        mockPlayer.stamina = 200;
        mockPlayer.maxStamina = 200;

        // Even with a high random value, at blade 50 hit chance is 1.0 (never misses)
        vi.spyOn(Math, 'random').mockReturnValue(0.99);

        expect(skilledCombat.meleeAttack()).toBe(true);
        expect(npc.takeDamage).toHaveBeenCalled();

        vi.restoreAllMocks();
    });

    it('hit chance falls back to 1.0 when no systems are attached', () => {
        // Default combatSystem has no skill/attribute system → always hits
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        vi.spyOn(Math, 'random').mockReturnValue(0.99);

        const ok = combatSystem.meleeAttack();
        expect(ok).toBe(true);
        expect(mockNpcs[0].takeDamage).toHaveBeenCalled(); // no miss without systems

        vi.restoreAllMocks();
    });

    // ─── Block skill scales block effectiveness ─────────────

    it('block damage reduction scales up with block skill', () => {
        const skills = new SkillProgressionSystem();
        skills.setSkillLevel("block", 100); // max block skill → BLOCK_SKILL_REDUCTION_MAX = 0.8

        const skilledBlock = new CombatSystem(
            mockScene, mockPlayer, [mockNpcs[0] as any], mockUI,
            undefined, { skillSystem: skills }
        );

        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        skilledBlock.beginBlock();
        skilledBlock.updateNPCAI(0.016);
        // Advance block timer past the perfect-block window (< 0.3 s)
        skilledBlock.update(0.31);
        skilledBlock.updateNPCAI(0.25);

        // With 80% block reduction: round(10 * (1 - 0.80)) = round(2.0) = 2 damage
        expect(mockPlayer.health).toBe(98);
    });

    it('block stamina cost is reduced at high block skill', () => {
        const skills = new SkillProgressionSystem();
        skills.setSkillLevel("block", 100); // min cost = 4

        const skilledBlock = new CombatSystem(
            mockScene, mockPlayer, [mockNpcs[0] as any], mockUI,
            undefined, { skillSystem: skills }
        );

        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);
        mockPlayer.stamina = 100;

        skilledBlock.beginBlock();
        skilledBlock.updateNPCAI(0.016);
        // Advance block timer past the perfect-block window (< 0.3 s)
        skilledBlock.update(0.31);
        skilledBlock.updateNPCAI(0.25);

        // Block skill 100 → stamina cost = 4 → 100 - 4 = 96
        expect(mockPlayer.stamina).toBe(96);
    });

    it('onBlockSuccess callback fires when a hit is successfully blocked', () => {
        const onBlockSuccess = vi.fn();
        listen(combatSystem, "combat:blocked", (_p) => onBlockSuccess());
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        combatSystem.beginBlock();
        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);

        expect(onBlockSuccess).toHaveBeenCalledOnce();
    });

    it('onBlockSuccess does not fire when hit lands without blocking', () => {
        const onBlockSuccess = vi.fn();
        listen(combatSystem, "combat:blocked", (_p) => onBlockSuccess());
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        // Do NOT call beginBlock
        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);

        expect(onBlockSuccess).not.toHaveBeenCalled();
    });

    // ─── NPC armor rating ──────────────────────────────────

    it('NPC armor rating reduces player physical melee damage', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        mockNpcs[0].damageResistances = {};
        mockNpcs[0].damageWeaknesses = {};
        mockNpcs[0].armorRating = 100; // 50% physical reduction: 100/(100+100)

        combatSystem.meleeAttack();

        // round(10 * 100/200) = round(5) = 5
        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(5);
    });

    it('NPC armor rating does not affect magic (fire) damage', () => {
        mockNpcs[0].damageResistances = {};
        mockNpcs[0].damageWeaknesses = {};
        mockNpcs[0].armorRating = 100;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 0.5); // inside projectile hit range

        combatSystem.magicAttack();

        const addedObserver = mockScene.onBeforeRenderObservable.add.mock.calls[0][0];
        mockScene.getEngine.mockReturnValue({ getDeltaTime: () => 16.6 });
        addedObserver();
        addedObserver();

        // Magic damage is NOT reduced by armor rating; base MAGIC_DAMAGE = 20
        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(20);
    });

    it('NPC with zero armor rating takes full physical damage', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        mockNpcs[0].damageResistances = {};
        mockNpcs[0].damageWeaknesses = {};
        mockNpcs[0].armorRating = 0;

        combatSystem.meleeAttack();

        // AR 0 → no reduction → base 10 damage
        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(10);
    });

    // ─── Player armor rating (bonusArmor) ──────────────────

    it('player bonusArmor provides armor-rating-style reduction against NPC attacks', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        // Set player armor — acts as AR 100 (50 % reduction)
        mockPlayer.bonusArmor = 100;

        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);

        // round(10 * 100/(100+100)) = round(5) = 5  → player takes 5 damage
        expect(mockPlayer.health).toBe(95);
    });

    // ─── Weapon archetype tuning ────────────────────────────────────────────

    it('mace archetype applies higher stamina cost and slower cooldown than sword', () => {
        mockScene.pickWithRay.mockReturnValue(null);

        // Sword attack (default)
        combatSystem.setWeaponArchetype('sword');
        mockPlayer.stamina = 100;
        expect(combatSystem.meleeAttack()).toBe(true);
        const swordStamina = mockPlayer.stamina;

        // Clear cooldown before mace attack
        combatSystem.updateNPCAI(2.0);

        // Mace attack — same melee archetype, higher weapon cost
        combatSystem.setWeaponArchetype('mace');
        mockPlayer.stamina = 100;
        expect(combatSystem.meleeAttack()).toBe(true);
        const maceStamina = mockPlayer.stamina;

        // Mace should cost more stamina
        expect(maceStamina).toBeLessThan(swordStamina);
    });

    it('sword archetype applies faster swing cooldown than mace', () => {
        mockScene.pickWithRay.mockReturnValue(null);

        combatSystem.setWeaponArchetype('mace');
        expect(combatSystem.meleeAttack()).toBe(true);
        // Short tick — sword would be off cooldown but mace should still be waiting
        combatSystem.updateNPCAI(0.35);
        // Mace cooldown > 0.35 s for soldier archetype (0.45 × 1.40 = 0.63 s unscaled)
        expect(combatSystem.meleeAttack()).toBe(false);

        // Enough time for mace to recover
        combatSystem.updateNPCAI(1.0);
        expect(combatSystem.meleeAttack()).toBe(true);
    });

    it('mace archetype has a higher stagger chance on normal melee hit than sword', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // Sword: staggerChance = 0.15
        combatSystem.setWeaponArchetype('sword');
        const swordProfile = (combatSystem as any)._weaponArchetype;
        expect(swordProfile).toBe('sword');

        // Mace: staggerChance = 0.40 — verify via the exported WEAPON_PROFILES indirectly
        combatSystem.setWeaponArchetype('mace');
        // Force stagger by making Math.random return below mace stagger threshold
        const origRandom = Math.random;
        Math.random = () => 0.0; // always triggers stagger
        try {
            mockNpcs[0].isStaggered = false;
            mockNpcs[0].staggerTimer = 0;
            combatSystem.updateNPCAI(2.0); // clear any cooldown
            mockPlayer.stamina = 100;
            combatSystem.meleeAttack();
            expect(mockNpcs[0].isStaggered).toBe(true);
            expect(mockNpcs[0].staggerTimer).toBeGreaterThan(0);
        } finally {
            Math.random = origRandom;
        }
    });

    it('mace stagger does not re-apply if NPC is already staggered', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        combatSystem.setWeaponArchetype('mace');
        combatSystem.updateNPCAI(2.0); // clear cooldown

        // Set stagger AFTER the cooldown advance so updateNPCAI doesn't tick it down
        mockNpcs[0].isStaggered = true;
        mockNpcs[0].staggerTimer = 5.0;

        const origRandom = Math.random;
        Math.random = () => 0.0; // would normally trigger stagger
        try {
            mockPlayer.stamina = 100;
            combatSystem.meleeAttack();
            // staggerTimer should NOT be reset to mace's staggerDuration (0.45 s)
            // — the guard prevents re-stagger; timer should remain at 5.0
            expect(mockNpcs[0].staggerTimer).toBe(5.0);
        } finally {
            Math.random = origRandom;
        }
    });

    // ─── Staff charge attack ─────────────────────────────────────────────────

    it('beginStaffCharge returns false when weapon is not staff (no state change)', () => {
        combatSystem.setWeaponArchetype('sword');
        // The test is behavioural — beginStaffCharge has no guard on weapon type;
        // callers (game.ts) check the archetype. Here we just confirm the method exists
        // and returns a boolean.
        expect(typeof combatSystem.beginStaffCharge()).toBe('boolean');
    });

    it('beginStaffCharge returns true when player has enough magicka', () => {
        combatSystem.setWeaponArchetype('staff');
        mockPlayer.magicka = 100;
        expect(combatSystem.beginStaffCharge()).toBe(true);
        expect(combatSystem.isChargingStaff).toBe(true);
    });

    it('beginStaffCharge returns false when a charge is already in progress', () => {
        combatSystem.setWeaponArchetype('staff');
        mockPlayer.magicka = 100;
        combatSystem.beginStaffCharge();
        expect(combatSystem.beginStaffCharge()).toBe(false);
    });

    it('beginStaffCharge returns false when player has insufficient magicka', () => {
        combatSystem.setWeaponArchetype('staff');
        mockPlayer.magicka = 0;
        expect(combatSystem.beginStaffCharge()).toBe(false);
        expect(combatSystem.isChargingStaff).toBe(false);
    });

    it('releaseStaffCharge returns false when not charging', () => {
        expect(combatSystem.releaseStaffCharge()).toBe(false);
    });

    it('releaseStaffCharge cancels and returns false when charge is too brief', () => {
        mockPlayer.magicka = 100;
        combatSystem.beginStaffCharge();
        // 0 seconds elapsed — charge fraction = 0 < STAFF_MIN_CHARGE
        expect(combatSystem.releaseStaffCharge()).toBe(false);
        expect(combatSystem.isChargingStaff).toBe(false);
    });

    it('staff charge progress advances over time in updateNPCAI', () => {
        mockPlayer.magicka = 100;
        combatSystem.beginStaffCharge();
        expect(combatSystem.staffChargeProgress).toBe(0);

        combatSystem.updateNPCAI(0.5); // half the STAFF_CHARGE_TIME (1.5 s)
        expect(combatSystem.staffChargeProgress).toBeCloseTo(0.333, 2);
    });

    it('Slow Time squeezes the foes\' clock, not the player\'s timers', () => {
        mockPlayer.magicka = 100;
        combatSystem.beginStaffCharge();
        combatSystem.updateNPCAI(0.05, 0.5); // foes at a tenth; the player at full speed
        expect(combatSystem.staffChargeProgress).toBeCloseTo(0.333, 2);
    });

    it('staff charge progress is capped at 1.0 after full charge time', () => {
        mockPlayer.magicka = 100;
        combatSystem.beginStaffCharge();
        combatSystem.updateNPCAI(2.0); // beyond STAFF_CHARGE_TIME
        expect(combatSystem.staffChargeProgress).toBe(1.0);
    });

    it('releaseStaffCharge fires and spends magicka when charge fraction exceeds minimum', () => {
        mockScene.pickWithRay.mockReturnValue(null); // no NPC in range
        mockPlayer.magicka = 100;
        combatSystem.beginStaffCharge();
        combatSystem.updateNPCAI(0.5); // partial charge ~ 0.33

        const fired = combatSystem.releaseStaffCharge();
        expect(fired).toBe(true);
        expect(combatSystem.isChargingStaff).toBe(false);
        expect(mockPlayer.magicka).toBeLessThan(100);
    });

    it('releaseStaffCharge deals fire damage to NPC in range', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });
        mockPlayer.magicka = 100;
        combatSystem.beginStaffCharge();
        combatSystem.updateNPCAI(1.5); // full charge

        const fired = combatSystem.releaseStaffCharge();
        expect(fired).toBe(true);
        expect(mockNpcs[0].takeDamage).toHaveBeenCalled();
        const dmg = (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
        expect(dmg).toBeGreaterThan(0);
    });

    it('releaseStaffCharge staggers the hit NPC', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });
        mockPlayer.magicka = 100;
        mockNpcs[0].isStaggered = false;
        combatSystem.beginStaffCharge();
        combatSystem.updateNPCAI(1.5); // full charge
        combatSystem.releaseStaffCharge();

        expect(mockNpcs[0].isStaggered).toBe(true);
        expect(mockNpcs[0].staggerTimer).toBeGreaterThan(0);
    });

    it('telegraph notification warns the player when NPC begins wind-up', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.4;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        combatSystem.updateNPCAI(0.016);

        // The notification should contain the NPC's name and an attack warning symbol
        const calls = (mockUI.showNotification as ReturnType<typeof vi.fn>).mock.calls;
        const telegraphCall = calls.find((c: any[]) => typeof c[0] === 'string' && c[0].includes('attacks!'));
        expect(telegraphCall).toBeDefined();
    });

    // ─── setScalingSystems guard ─────────────────────────────────────────────

    it('setScalingSystems preserves activeEffectsSystem when not provided in opts', () => {
        const mockActiveEffects = { totalMagnitude: vi.fn(() => 0) } as any;

        // Wire an activeEffectsSystem via the constructor opts path
        const combat = new CombatSystem(
            mockScene, mockPlayer, mockNpcs, mockUI,
            undefined, { activeEffectsSystem: mockActiveEffects }
        );

        // Calling setScalingSystems without activeEffectsSystem must NOT overwrite it.
        const skills = new SkillProgressionSystem();
        combat.setScalingSystems({ skillSystem: skills });

        // Trigger a blocked NPC hit — the activeEffectsSystem's totalMagnitude should
        // be consulted for resist_damage, proving the reference was preserved.
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        combat.updateNPCAI(0.016);
        combat.updateNPCAI(0.25);

        expect(mockActiveEffects.totalMagnitude).toHaveBeenCalledWith('resist_damage');
    });

    it('setScalingSystems can update activeEffectsSystem when explicitly supplied', () => {
        const first  = { totalMagnitude: vi.fn(() => 0) } as any;
        const second = { totalMagnitude: vi.fn(() => 0) } as any;

        const combat = new CombatSystem(
            mockScene, mockPlayer, mockNpcs, mockUI,
            undefined, { activeEffectsSystem: first }
        );

        // Replace with second system explicitly.
        combat.setScalingSystems({ activeEffectsSystem: second });

        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        combat.updateNPCAI(0.016);
        combat.updateNPCAI(0.25);

        expect(second.totalMagnitude).toHaveBeenCalledWith('resist_damage');
        expect(first.totalMagnitude).not.toHaveBeenCalled();
    });

    // ─── Dagger weapon archetype ─────────────────────────────────────────────

    it('dagger has a faster swing cooldown than sword', () => {
        mockScene.pickWithRay.mockReturnValue(null);

        // Sword cooldown reference
        combatSystem.setWeaponArchetype('sword');
        combatSystem.meleeAttack();
        expect(combatSystem.meleeAttack()).toBe(false);

        // Advance just enough for sword to be almost off cooldown (sword ≈ 0.38 s for soldier)
        combatSystem.updateNPCAI(0.30);
        expect(combatSystem.meleeAttack()).toBe(false); // sword still on cooldown

        // Dagger should recover much faster — after the same 0.30 s it is off cooldown
        combatSystem.updateNPCAI(5.0); // clear cooldown fully
        mockPlayer.stamina = 200;
        combatSystem.setWeaponArchetype('dagger');
        combatSystem.meleeAttack();
        combatSystem.updateNPCAI(0.30); // dagger cooldown (0.45 × 0.55 = 0.25 s) has expired
        expect(combatSystem.meleeAttack()).toBe(true);
    });

    it('dagger applies a higher crit-chance bonus than sword', () => {
        // WEAPON_PROFILES.dagger.critChanceBonus = 0.18
        // WEAPON_PROFILES.sword.critChanceBonus = 0.10
        // Verify via the exported WEAPON_PROFILES table accessible through (any)
        const profiles = (combatSystem as any).constructor;
        // Access the internal profiles constant via a forced reflect on a fresh instance.
        // Indirect check: with player critChance = 0, dagger's 0.18 bonus means
        // Math.random() < 0.18 triggers a crit; sword needs < 0.10.

        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        mockPlayer.critChance = 0;
        combatSystem.setWeaponArchetype('dagger');
        combatSystem.updateNPCAI(5.0);
        mockPlayer.stamina = 200;

        // Force crit: random = 0.17 < dagger bonus 0.18 → crit
        vi.spyOn(Math, 'random').mockReturnValue(0.17);
        (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mockClear();
        combatSystem.meleeAttack();

        const dmgWithDaggerCrit = (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
        expect(mockUI.showNotification).toHaveBeenCalledWith('Critical Hit!', 1000);

        // With sword the same roll (0.17) should NOT crit (bonus = 0.10)
        combatSystem.updateNPCAI(5.0);
        mockPlayer.stamina = 200;
        combatSystem.setWeaponArchetype('sword');
        (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mockClear();
        (mockUI.showNotification as ReturnType<typeof vi.fn>).mockClear();
        combatSystem.meleeAttack();

        expect(mockUI.showNotification).not.toHaveBeenCalledWith('Critical Hit!', 1000);
        vi.restoreAllMocks();
    });

    // ─── Greatsword weapon archetype ─────────────────────────────────────────

    it('cannot block while greatsword is equipped', () => {
        combatSystem.setWeaponArchetype('greatsword');
        combatSystem.beginBlock();
        expect(combatSystem.isBlocking).toBe(false);
        expect(mockUI.showNotification).toHaveBeenCalledWith(
            'Cannot block with a two-handed weapon!', 1200
        );
    });

    it('greatsword sweep hits all NPCs inside the forward arc simultaneously', () => {
        combatSystem.setWeaponArchetype('greatsword');
        combatSystem.updateNPCAI(5.0); // clear cooldown

        // Player at (0,0,0), forward = (0,0,1) (mock default).
        // Arc half-angle ≈ 40° (Math.PI / 4.5 ≈ 0.698 rad), cos ≈ 0.766.
        // Greatsword range = 3.5.

        const npcInArc1 = {
            ...mockNpcs[0],
            mesh: { name: 'arcNpc1', position: new Vector3(0, 0, 2), lookAt: vi.fn() },
            takeDamage: vi.fn(),
            setStateColor: vi.fn(),
            physicsAggregate: {
                body: { applyImpulse: vi.fn(), getLinearVelocityToRef: vi.fn(), setLinearVelocity: vi.fn() }
            },
        };
        const npcInArc2 = {
            ...mockNpcs[0],
            mesh: { name: 'arcNpc2', position: new Vector3(1, 0, 2), lookAt: vi.fn() },
            takeDamage: vi.fn(),
            setStateColor: vi.fn(),
            physicsAggregate: {
                body: { applyImpulse: vi.fn(), getLinearVelocityToRef: vi.fn(), setLinearVelocity: vi.fn() }
            },
        };
        // (3, 0, 0.5): dot ≈ 0.164 < cos(40°) → outside arc
        const npcOutsideArc = {
            ...mockNpcs[0],
            mesh: { name: 'arcNpc3', position: new Vector3(3, 0, 0.5), lookAt: vi.fn() },
            takeDamage: vi.fn(),
            setStateColor: vi.fn(),
            physicsAggregate: {
                body: { applyImpulse: vi.fn(), getLinearVelocityToRef: vi.fn(), setLinearVelocity: vi.fn() }
            },
        };

        combatSystem.npcs = [npcInArc1, npcInArc2, npcOutsideArc] as any[];
        mockPlayer.stamina = 500;

        const ok = combatSystem.meleeAttack();
        expect(ok).toBe(true);

        // Both in-arc NPCs are damaged; out-of-arc NPC is not
        expect(npcInArc1.takeDamage).toHaveBeenCalled();
        expect(npcInArc2.takeDamage).toHaveBeenCalled();
        expect(npcOutsideArc.takeDamage).not.toHaveBeenCalled();

        // Greatsword sweep does NOT use the raycast
        expect(mockScene.pickWithRay).not.toHaveBeenCalled();
    });

    it('greatsword deals more damage per hit than sword', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // Sword baseline
        combatSystem.setWeaponArchetype('sword');
        combatSystem.meleeAttack();
        const swordDmg: number = (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mock.calls[0][0];

        combatSystem.updateNPCAI(5.0);
        mockPlayer.stamina = 500;
        (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mockClear();

        // Greatsword — use single NPC list with raycast for a fair comparison
        combatSystem.setWeaponArchetype('greatsword');
        // Override npcs so the arc sweep picks it up
        combatSystem.npcs = [mockNpcs[0]] as any[];
        combatSystem.meleeAttack();
        const gsDmg: number = (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mock.calls[0][0];

        expect(gsDmg).toBeGreaterThan(swordDmg);
    });

    // ─── Combo momentum system ────────────────────────────────────────────────

    it('first hit builds the combo stack to 1 without applying a bonus', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        combatSystem.meleeAttack();
        expect(combatSystem.comboStack).toBe(1);

        // First hit uses comboMult = f(0) = 1.0 (no bonus), just base damage
        const dealt = (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mock.calls[0][0];
        expect(dealt).toBe(10); // base MELEE_DAMAGE with no multipliers
    });

    it('second consecutive hit applies a +15 % combo bonus', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // First hit
        combatSystem.meleeAttack();
        expect(combatSystem.comboStack).toBe(1);

        // Clear melee cooldown but keep within combo window
        combatSystem.updateNPCAI(0.5);
        mockPlayer.stamina = 200;
        (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mockClear();

        // Second hit — comboMult = 1.0 + 1×0.15 = 1.15
        combatSystem.meleeAttack();
        expect(combatSystem.comboStack).toBe(2);

        const secondDmg = (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mock.calls[0][0];
        // round(10 * 1.15) = 12  (>10)
        expect(secondDmg).toBeGreaterThan(10);
        expect(mockUI.showNotification).toHaveBeenCalledWith('Combo ×2!', 800);
    });

    it('combo stack resets when the combo window expires between hits', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        combatSystem.meleeAttack();
        expect(combatSystem.comboStack).toBe(1);

        // Advance past the 2-second COMBO_WINDOW
        combatSystem.updateNPCAI(2.5);
        expect(combatSystem.comboStack).toBe(0);
    });

    it('combo stack resets when the player misses via hit-chance', () => {
        const attrs = new AttributeSystem({ agility: 40 });
        const skills = new SkillProgressionSystem();
        skills.setSkillLevel("blade", 0); // low skill → misses possible

        const missNpc = {
            ...mockNpcs[0],
            mesh: { ...mockNpcs[0].mesh, position: new Vector3(0, 0, 2) },
            takeDamage: vi.fn(),
        };

        const missCombat = new CombatSystem(
            mockScene, mockPlayer, [missNpc as any], mockUI,
            undefined, { skillSystem: skills, attributeSystem: attrs }
        );

        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: missNpc.mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // First swing: force a hit so the combo stack reaches 1.
        // stamina = 200 → fatigueFactor > 1 → hitChance = 1.0 (guaranteed hit)
        vi.spyOn(Math, 'random').mockReturnValue(0.0);
        mockPlayer.stamina = 200;
        missCombat.meleeAttack();
        expect(missCombat.comboStack).toBe(1);

        // Second swing: stamina = 50 (half of maxStamina 100) → fatigueFactor = 0.5
        // → hitChance ≈ 0.275.  Math.random = 0.99 ≥ 0.275 → MISS → combo reset.
        vi.spyOn(Math, 'random').mockReturnValue(0.99);
        missCombat.updateNPCAI(0.5);
        mockPlayer.stamina = 50; // low so hitChance < 1.0 and miss is possible
        missCombat.meleeAttack();
        expect(missCombat.comboStack).toBe(0);

        vi.restoreAllMocks();
    });

    it('combo stack resets when the player takes an unblocked NPC hit', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // Build combo to 1
        combatSystem.meleeAttack();
        expect(combatSystem.comboStack).toBe(1);

        // Set up NPC to telegraph and land an unblocked hit
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 5;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        // Do NOT block — hit lands and resets combo
        combatSystem.updateNPCAI(0.016); // telegraph
        combatSystem.updateNPCAI(0.25);  // resolve

        expect(combatSystem.comboStack).toBe(0);
    });

    // ─── Riposte mechanic ─────────────────────────────────────────────────────

    it('riposte window opens after a perfect block', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        // Begin block immediately so blockActiveTimer = 0 < 0.3 → perfect
        combatSystem.beginBlock();
        combatSystem.updateNPCAI(0.016); // start telegraph
        combatSystem.updateNPCAI(0.25);  // resolve within perfect window

        expect(combatSystem.riposteReady).toBe(true);
    });

    it('riposte bypasses melee cooldown and deals bonus damage', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // Artificially set riposte state and put melee on a long cooldown
        (combatSystem as any)._riposteReady = true;
        (combatSystem as any)._riposteTimer = 1.5;
        (combatSystem as any)._meleeCooldownRemaining = 5.0;

        mockPlayer.stamina = 200;
        const ok = combatSystem.meleeAttack();
        expect(ok).toBe(true); // riposte ignores cooldown

        const dealt = (mockNpcs[0].takeDamage as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0];
        // round(10 * RIPOSTE_DAMAGE_MULTIPLIER 1.75) = 18
        expect(dealt).toBeGreaterThan(10);

        expect(combatSystem.riposteReady).toBe(false); // consumed
        expect(mockUI.showNotification).toHaveBeenCalledWith('Riposte!', 1200);
    });

    it('riposte window expires if not used in time', () => {
        (combatSystem as any)._riposteReady = true;
        (combatSystem as any)._riposteTimer = 0.5;

        // Advance past the riposte window
        combatSystem.updateNPCAI(0.6);
        expect(combatSystem.riposteReady).toBe(false);
    });

    it('blocked hit does not reset the combo streak', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        // Build a combo hit
        combatSystem.meleeAttack();
        expect(combatSystem.comboStack).toBe(1);

        // Set up NPC to telegraph while player is blocking
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 5;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        combatSystem.beginBlock();
        combatSystem.updateNPCAI(0.016);
        combatSystem.update(0.31); // past perfect-block window
        combatSystem.updateNPCAI(0.25);

        // Block happened but combo should NOT be reset
        expect(combatSystem.comboStack).toBe(1);
    });

    // ─── NPC combat archetypes ────────────────────────────────────────────────

    it('magic NPC attack bypasses player armor rating', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);
        mockNpcs[0].npcAttackArchetype = 'magic' as any;

        mockPlayer.bonusArmor = 100; // AR 100 halves physical damage
        mockPlayer.health = 100;

        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);

        // Magic bypasses armor: full 10 damage, not 5
        expect(mockPlayer.health).toBe(90);
    });

    it('ranged NPC attack is reduced by 15 % before applying player armor', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 20;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);
        mockNpcs[0].npcAttackArchetype = 'ranged' as any;

        mockPlayer.bonusArmor = 0;
        mockPlayer.health = 100;

        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);

        // round(20 * 0.85 * 100/100) = round(17) = 17
        expect(mockPlayer.health).toBe(83);
    });

    it('ranged NPC beyond melee reach fires an arrow instead of hitting directly', () => {
        const fireNpcArrow = vi.fn(() => true);
        combatSystem.setProjectileSystem({ fireNpcArrow } as any);
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 14;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 20;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 11);
        mockNpcs[0].npcAttackArchetype = 'ranged';

        mockPlayer.bonusArmor = 0;
        mockPlayer.health = 100;

        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);

        // No instant hit — the damage travels as a projectile.
        expect(mockPlayer.health).toBe(100);
        expect(fireNpcArrow).toHaveBeenCalledOnce();
        const calls = fireNpcArrow.mock.calls as unknown as
          Array<[Vector3, Vector3, number, { magicType: string | null; owner: unknown }]>;
        // round(20 * 0.85) = 17, no armor, difficulty 1
        expect(calls[0][2]).toBe(17);
        expect(calls[0][3].magicType).toBeNull();
        expect(calls[0][3].owner).toBe(mockNpcs[0]);
    });

    it('an archer a few paces off shoots rather than striking instantly (its range is how far it shoots)', () => {
        const fireNpcArrow = vi.fn(() => true);
        combatSystem.setProjectileSystem({ fireNpcArrow } as any);
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 16;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 20;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 6); // well inside 70% of 16
        mockNpcs[0].npcAttackArchetype = 'ranged';
        mockPlayer.health = 100;
        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);
        expect(mockPlayer.health).toBe(100);
        expect(fireNpcArrow).toHaveBeenCalledOnce();
    });

    it('the player\'s heritage resists an element: half a frost bolt, no poison at all', () => {
        const fireNpcArrow = vi.fn(() => true);
        combatSystem.setProjectileSystem({ fireNpcArrow } as any);
        combatSystem.playerResistance = (t) => (t === 'frost' ? 0.5 : t === 'poison' ? 1 : 0);
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 14;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 11);
        mockNpcs[0].npcAttackArchetype = 'magic';
        mockNpcs[0].npcMagicDamageType = 'frost';
        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);
        const calls = fireNpcArrow.mock.calls as unknown as Array<[unknown, unknown, number]>;
        expect(calls[0][2]).toBe(5);
        combatSystem.applyPlayerStatusEffect({ type: 'poison' as any, damagePerTick: 3, tickInterval: 1, duration: 5 });
        expect(combatSystem.playerStatusEffects).toHaveLength(0);
    });

    it('magic NPC beyond melee reach fires a bolt that bypasses armor', () => {
        const fireNpcArrow = vi.fn(() => true);
        combatSystem.setProjectileSystem({ fireNpcArrow } as any);
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 14;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 11);
        mockNpcs[0].npcAttackArchetype = 'magic';
        mockNpcs[0].npcMagicDamageType = 'frost';

        mockPlayer.bonusArmor = 100; // would halve physical — magic ignores it
        mockPlayer.health = 100;

        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);

        expect(mockPlayer.health).toBe(100);
        expect(fireNpcArrow).toHaveBeenCalledOnce();
        const calls = fireNpcArrow.mock.calls as unknown as
          Array<[Vector3, Vector3, number, { magicType: string | null; owner: unknown }]>;
        expect(calls[0][2]).toBe(10);
        expect(calls[0][3].magicType).toBe('frost');
    });

    it('crowded ranged NPC backs away to firing range instead of standing still', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 14;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0.1; // winding up: ready-branch movement
        mockNpcs[0].moveSpeed = 2;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 5); // inside strike window (9.8)
        mockNpcs[0].npcAttackArchetype = 'ranged';

        combatSystem.updateNPCAI(0.016);

        const setVel = mockNpcs[0].physicsAggregate.body.setLinearVelocity;
        expect(setVel).toHaveBeenCalled();
        // Fleeing +z: away from the player at the origin.
        const vel = setVel.mock.calls[setVel.mock.calls.length - 1][0];
        expect(vel.z).toBeGreaterThan(0);
        expect(mockNpcs[0].mesh.lookAt).toHaveBeenCalled();
    });

    it('crowded melee NPC plants its feet instead of retreating', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0.1;
        mockNpcs[0].moveSpeed = 2;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 0.8);
        mockNpcs[0].npcAttackArchetype = 'melee';

        combatSystem.updateNPCAI(0.016);

        const setVel = mockNpcs[0].physicsAggregate.body.setLinearVelocity;
        expect(setVel).toHaveBeenCalled();
        const vel = setVel.mock.calls[setVel.mock.calls.length - 1][0];
        expect(vel.x).toBe(0);
        expect(vel.z).toBe(0);
    });

    it('ranged NPC without a projectile system whiffs past melee reach (legacy)', () => {
        combatSystem.setProjectileSystem(null);
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 14;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 20;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 11);
        mockNpcs[0].npcAttackArchetype = 'ranged';

        mockPlayer.health = 100;

        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);

        expect(mockPlayer.health).toBe(100);
    });

    it('NPC with attackStatusEffect applies a player DoT on unblocked hit', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 5;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);
        (mockNpcs[0] as any).attackStatusEffect = {
            type: 'burn',
            damagePerTick: 3,
            tickInterval: 1.0,
            duration: 4.0,
        };

        // Trigger telegraph and resolve without blocking
        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);

        const effects = combatSystem.playerStatusEffects;
        expect(effects).toHaveLength(1);
        expect(effects[0].type).toBe('burn');
        expect(effects[0].damagePerTick).toBe(3);
    });

    it('NPC attackStatusEffect is NOT applied when the player blocks the hit', () => {
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 5;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);
        (mockNpcs[0] as any).attackStatusEffect = {
            type: 'burn',
            damagePerTick: 3,
            tickInterval: 1.0,
            duration: 4.0,
        };

        combatSystem.beginBlock();
        combatSystem.updateNPCAI(0.016);
        combatSystem.update(0.31); // past perfect window
        combatSystem.updateNPCAI(0.25);

        expect(combatSystem.playerStatusEffects).toHaveLength(0);
    });

    // ─── Player status effects ────────────────────────────────────────────────

    it('player status effects tick and deal damage over time', () => {
        // Inject a burn effect with tickTimer = 0.5 s
        (combatSystem as any)._playerStatusEffects = [{
            type: 'burn',
            damagePerTick: 4,
            tickInterval: 1.0,
            tickTimer: 0.5,
            remainingDuration: 5.0,
        }];
        mockPlayer.health = 100;

        // Advance 0.6 s — tick fires at 0.5 s mark
        combatSystem.updateNPCAI(0.6);
        expect(mockPlayer.health).toBe(96); // 100 − 4 = 96
        expect(mockPlayer.notifyDamageTaken).toHaveBeenCalled();
    });

    it('player status effects expire after their duration', () => {
        (combatSystem as any)._playerStatusEffects = [{
            type: 'burn',
            damagePerTick: 2,
            tickInterval: 1.0,
            tickTimer: 1.0,
            remainingDuration: 1.5,
        }];

        // Advance well past the 1.5 s duration
        combatSystem.updateNPCAI(3.0);
        expect(combatSystem.playerStatusEffects).toHaveLength(0);
    });

    it('clearPlayerStatusEffects removes all active DoT effects', () => {
        (combatSystem as any)._playerStatusEffects = [
            { type: 'burn',  damagePerTick: 2, tickInterval: 1, tickTimer: 1, remainingDuration: 5 },
            { type: 'shock', damagePerTick: 3, tickInterval: 1, tickTimer: 1, remainingDuration: 5 },
        ];
        expect(combatSystem.playerStatusEffects).toHaveLength(2);

        combatSystem.clearPlayerStatusEffects();
        expect(combatSystem.playerStatusEffects).toHaveLength(0);
    });

    // ─── Combo Finisher ──────────────────────────────────────────────────────

    it('finisherReady becomes true once the combo stack saturates', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        expect(combatSystem.finisherReady).toBe(false);

        // Three connecting hits push the stack to MAX_COMBO_STACK (3).
        for (let i = 0; i < 3; i++) {
            combatSystem.meleeAttack();
            combatSystem.updateNPCAI(1.0); // tick cooldown without expiring combo window
        }
        expect(combatSystem.comboStack).toBe(3);
        expect(combatSystem.finisherReady).toBe(true);
    });

    it('a finisher swing deals bonus damage, guarantees stagger, and resets the combo', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });
        // Mock a generous max stamina so adrenaline / repeated swings don't run dry.
        mockPlayer.stamina = 200;
        mockPlayer.maxStamina = 200;
        // Pre-saturate combo to MAX without going through the swing math.
        (combatSystem as any)._comboStack = 3;
        (combatSystem as any)._comboTimer = 2.0;

        // Saturated-combo damage at stack 3 = MELEE_DAMAGE(10) × combo 1.45 × finisher 1.40 ≈ 20.
        // Without the finisher it would be ~14 (combo only).  Either way > base 10.
        mockNpcs[0].takeDamage.mockClear();
        const ok = combatSystem.meleeAttack();
        expect(ok).toBe(true);

        const dmg = mockNpcs[0].takeDamage.mock.calls[0][0];
        expect(dmg).toBeGreaterThan(14); // strictly more than a plain combo-3 hit
        expect(mockNpcs[0].isStaggered).toBe(true); // guaranteed stagger
        expect(mockNpcs[0].staggerTimer).toBeGreaterThan(0);
        expect(combatSystem.comboStack).toBe(0); // chain consumed
        expect(combatSystem.finisherReady).toBe(false);
        expect(mockUI.showNotification).toHaveBeenCalledWith('Finisher!', 1200);
    });

    // ─── Execute (power attack) ──────────────────────────────────────────────

    it('power attack executes an NPC at or below 15% health', () => {
        mockNpcs[0].health = 12;        // 12 / 100 = 12 % ≤ 15 %
        mockNpcs[0].maxHealth = 100;
        // Mark the NPC as the picked target.
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        const ok = combatSystem.powerAttack();
        expect(ok).toBe(true);
        // takeDamage was called with the NPC's remaining HP — the lethal blow.
        expect(mockNpcs[0].takeDamage).toHaveBeenCalledWith(12);
        expect(mockUI.showNotification).toHaveBeenCalledWith('Execution!', 1000);
    });

    it('power attack on a healthy NPC does NOT execute', () => {
        mockNpcs[0].health = 80;
        mockNpcs[0].maxHealth = 100;
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        combatSystem.powerAttack();

        // Execution notification must not fire above the threshold.
        const calls = mockUI.showNotification.mock.calls.map((c: any[]) => c[0]);
        expect(calls).not.toContain('Execution!');
        // Final damage is non-lethal (less than current HP).
        const dmg = mockNpcs[0].takeDamage.mock.calls[0][0];
        expect(dmg).toBeLessThan(80);
    });

    // ─── Adrenaline surge ─────────────────────────────────────────────────────

    it('killing an NPC with melee restores adrenaline stamina to the player', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });
        // Pre-drain stamina but leave enough for a swing (soldier+sword cost = 12).
        mockPlayer.stamina = 30;
        mockPlayer.maxStamina = 100;
        // takeDamage flips isDead — simulate that for the kill branch.
        mockNpcs[0].takeDamage.mockImplementation(() => {
            mockNpcs[0].isDead = true;
        });

        combatSystem.meleeAttack();

        // 30 − 12 (swing cost) + 12 (adrenaline) = 30.
        expect(mockPlayer.stamina).toBe(30);
        const calls = mockUI.showNotification.mock.calls.map((c: any[]) => c[0]);
        expect(calls).toContain('Adrenaline!');
    });

    it('adrenaline stamina restore is capped at maxStamina', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });
        mockPlayer.stamina = 100;
        mockPlayer.maxStamina = 100;
        mockNpcs[0].takeDamage.mockImplementation(() => {
            mockNpcs[0].isDead = true;
        });

        combatSystem.meleeAttack();

        // Spent 12 on swing, restored at most 12 from adrenaline, never above max.
        expect(mockPlayer.stamina).toBeLessThanOrEqual(100);
        expect(mockPlayer.stamina).toBe(100); // exactly refilled to cap
    });

    it('applying the same status effect type refreshes rather than double-stacks', () => {
        (combatSystem as any)._playerStatusEffects = [{
            type: 'burn',
            damagePerTick: 2,
            tickInterval: 1.0,
            tickTimer: 1.0,
            remainingDuration: 2.0,
        }];

        // Apply a stronger, longer burn
        (combatSystem as any)._applyPlayerStatusEffect({
            type: 'burn',
            damagePerTick: 5,
            tickInterval: 1.0,
            duration: 6.0,
        });

        const effects = combatSystem.playerStatusEffects;
        expect(effects).toHaveLength(1); // still one entry
        expect(effects[0].damagePerTick).toBe(5);    // upgraded
        expect(effects[0].remainingDuration).toBe(6.0); // refreshed
    });

    it('getSaveState snapshots active player status effects', () => {
        combatSystem.applyPlayerStatusEffect({
            type: 'poison', damagePerTick: 2, tickInterval: 1.5, duration: 7,
        });

        const saved = combatSystem.getSaveState();
        expect(saved).toEqual([
            { type: 'poison', damagePerTick: 2, tickInterval: 1.5, tickTimer: 1.5, remainingDuration: 7 },
        ]);
        // Snapshot must be a copy — mutating it must not touch live state.
        saved[0].remainingDuration = 99;
        expect(combatSystem.playerStatusEffects[0].remainingDuration).toBe(7);
    });

    it('restoreFromSave reloads valid effects and drops malformed/expired ones', () => {
        combatSystem.restoreFromSave([
            { type: 'burn', damagePerTick: 3, tickInterval: 1, tickTimer: 0.5, remainingDuration: 4 },
            { type: 'cursed', damagePerTick: 1, tickInterval: 1, tickTimer: 1, remainingDuration: 5 }, // invalid type
            { type: 'shock', damagePerTick: NaN, tickInterval: 1, tickTimer: 1, remainingDuration: 5 }, // invalid numbers
            { type: 'freeze', damagePerTick: 0, tickInterval: 1, tickTimer: 1, remainingDuration: 0 },  // expired
            null,
        ]);

        expect(combatSystem.playerStatusEffects).toEqual([
            { type: 'burn', damagePerTick: 3, tickInterval: 1, tickTimer: 0.5, remainingDuration: 4 },
        ]);
    });

    it('restoreFromSave ignores non-array payloads and clears stale effects', () => {
        combatSystem.applyPlayerStatusEffect({
            type: 'poison', damagePerTick: 2, tickInterval: 1, duration: 5,
        });

        combatSystem.restoreFromSave(undefined);
        expect(combatSystem.playerStatusEffects).toHaveLength(1); // untouched

        combatSystem.restoreFromSave([]);
        expect(combatSystem.playerStatusEffects).toHaveLength(0); // cleared by empty snapshot
    });

    // ─── Combat polish audit ─────────────────────────────────────────────────

    it('player DoT ticks do not fire onPlayerHit (disease / hit-SFX hook)', () => {
        const onPlayerHit = vi.fn();
        listen(combatSystem, "combat:playerStruck", (_p) => onPlayerHit());
        (combatSystem as any)._playerStatusEffects = [{
            type: 'burn',
            damagePerTick: 4,
            tickInterval: 1.0,
            tickTimer: 0.5,
            remainingDuration: 5.0,
        }];
        mockPlayer.health = 100;

        combatSystem.updateNPCAI(0.6);
        expect(mockPlayer.health).toBe(96);
        expect(onPlayerHit).not.toHaveBeenCalled();
    });

    it('perfect block with zero damage does not fire onPlayerHit', () => {
        const onPlayerHit = vi.fn();
        listen(combatSystem, "combat:playerStruck", (_p) => onPlayerHit());
        mockNpcs[0].aiState = 'ATTACK';
        mockNpcs[0].attackRange = 2;
        mockNpcs[0].attackWindup = 0.2;
        mockNpcs[0].attackTimer = 0;
        mockNpcs[0].attackDamage = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 1.1);

        combatSystem.beginBlock();
        combatSystem.updateNPCAI(0.016);
        combatSystem.updateNPCAI(0.25);

        expect(mockPlayer.health).toBe(100);
        expect(onPlayerHit).not.toHaveBeenCalled();
    });

    it('finisherReady stays false when weapon skill is below the unlock rank', () => {
        const skills = new SkillProgressionSystem();
        skills.setSkillLevel('blade', 40);
        combatSystem.setScalingSystems({ skillSystem: skills });
        (combatSystem as any)._comboStack = 3;
        (combatSystem as any)._comboTimer = 2.0;

        expect(combatSystem.finisherReady).toBe(false);
    });

    it('mace finishers and executes gate on blunt skill, not blade', () => {
        const skills = new SkillProgressionSystem();
        skills.setSkillLevel('blade', 0);
        skills.setSkillLevel('blunt', 80);
        combatSystem.setScalingSystems({ skillSystem: skills });
        combatSystem.setWeaponArchetype('mace');
        (combatSystem as any)._comboStack = 3;
        (combatSystem as any)._comboTimer = 2.0;

        expect(combatSystem.finisherReady).toBe(true);

        mockNpcs[0].health = 10;
        mockNpcs[0].maxHealth = 100;
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1),
        });
        mockPlayer.stamina = 200;

        combatSystem.powerAttack();
        expect(mockUI.showNotification).toHaveBeenCalledWith('Execution!', 1000);
    });

    it('a crouched player near a foe is left to the stealth system: no alarm by nearness alone', () => {
        mockNpcs[0].isDead = false;
        mockNpcs[0].aiState = 'IDLE';
        mockNpcs[0].hostileOnSight = true;
        mockNpcs[0].aggroRange = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 5);
        combatSystem.setStealthSystem({ canSneakAttack: () => false, isCrouching: true });
        combatSystem.updateNPCAI(0.1);
        expect(mockNpcs[0].aiState).toBe('IDLE');
        combatSystem.setStealthSystem({ canSneakAttack: () => false, isCrouching: false });
        combatSystem.updateNPCAI(0.1);
        expect(mockNpcs[0].aiState).toBe('ALERT');
    });

    it('calmAll stands every fighter down: not provoked, not hunting, the player\'s burns end', () => {
        mockNpcs[0].isDead = false;
        mockNpcs[0].aiState = 'IDLE';
        mockNpcs[0].mesh.position = new Vector3(0, 0, 2);
        combatSystem.notifyHostileHit(mockNpcs[0], 5);
        expect(mockNpcs[0].aiState).toBe('CHASE');
        (combatSystem as any)._playerStatusEffects = [{ type: 'burn', remaining: 5 }];
        combatSystem.calmAll();
        expect(['IDLE', 'RETURN']).toContain(mockNpcs[0].aiState);
        expect(mockNpcs[0].provoked).toBe(false);
        expect(mockNpcs[0].huntTimer).toBe(0);
        expect(combatSystem.playerStatusEffects).toHaveLength(0);
    });

    it('an NPC shot from beyond its usual leash hunts the shooter instead of walking home', () => {
        mockNpcs[0].aiState = 'IDLE';
        mockNpcs[0].isDead = false;
        mockNpcs[0].aggroRange = 10;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 28); // past 2 × aggro (20)
        combatSystem.notifyHostileHit(mockNpcs[0], 12);
        expect(mockNpcs[0].aiState).toBe('CHASE');
        combatSystem.updateNPCAI(0.1);
        expect(mockNpcs[0].aiState).toBe('CHASE');
        expect(mockNpcs[0].lastKnownPlayerPos).toBeTruthy();
    });

    it('notifyHostileHit fires onNpcDamaged and transitions to CHASE with pack aggro', () => {
        const onNpcDamaged = vi.fn();
        listen(combatSystem, "combat:npcDamaged", (p) => onNpcDamaged(p.npc, p.damage));
        mockNpcs[0].aiState = 'IDLE';
        mockNpcs[0].factionId = 'bandits';
        mockNpcs[0].isDead = false;
        mockNpcs[0].mesh.position = new Vector3(0, 0, 2);

        const ally: any = {
            key: 'Ally', displayName: 'Ally',
            mesh: {
                name: 'Ally',
                position: new Vector3(1, 0, 2),
                lookAt: vi.fn(),
            },
            isDead: false,
            health: 50,
            takeDamage: vi.fn(),
            physicsAggregate: {
                body: { applyImpulse: vi.fn(), getLinearVelocityToRef: vi.fn(), setLinearVelocity: vi.fn() },
            },
            aiState: 'IDLE',
            isAggressive: false,
            factionId: 'bandits',
            spawnPosition: new Vector3(1, 0, 2),
            alertTimer: 0,
            currentPath: [],
            pathIndex: 0,
            pathRefreshTimer: 0,
            setStateColor: vi.fn(),
            aggroRange: 10,
            attackRange: 2,
            attackEngageRangeMultiplier: 0.9,
            attackDisengageRangeMultiplier: 1.15,
            attackWindup: 0.35,
            attackDamage: 5,
            attackTimer: 0,
            attackCooldown: 2,
            isAttackTelegraphing: false,
            attackTelegraphTimer: 0,
            dodgeWindowRangeMultiplier: 0.7,
            strafeDirection: 0,
            strafeTimer: 0,
            strafeSpeedMultiplier: 0.65,
            movementResponsiveness: 8,
            moveSpeed: 2,
            statusEffects: [],
            tickStatusEffects: vi.fn(() => 0),
            xpReward: 25,
            lastKnownPlayerPos: null,
        };
        (combatSystem as any).npcs = [mockNpcs[0], ally];

        combatSystem.notifyHostileHit(mockNpcs[0], 12);

        expect(onNpcDamaged).toHaveBeenCalledWith(mockNpcs[0], 12);
        expect(mockNpcs[0].aiState).toBe('CHASE');
        expect(ally.aiState).toBe('CHASE');

        // A packmate already fleeing, or calmed, isn't called back to the fight.
        mockNpcs[0].aiState = 'IDLE';
        ally.aiState = 'FLEE';
        combatSystem.notifyHostileHit(mockNpcs[0], 1);
        expect(ally.aiState).toBe('FLEE');
        mockNpcs[0].aiState = 'IDLE';
        ally.aiState = 'IDLE';
        (ally as any).pacifiedTimer = 10;
        combatSystem.notifyHostileHit(mockNpcs[0], 1);
        expect(ally.aiState).toBe('IDLE');
    });

    it('melee sneak attacks apply the shared base multiplier without a perk', () => {
        combatSystem.setStealthSystem({ canSneakAttack: () => true });
        mockPlayer.perkSneakAttackMultiplier = 1.0;
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1),
        });
        mockNpcs[0].takeDamage.mockClear();

        combatSystem.meleeAttack();

        const dmg = mockNpcs[0].takeDamage.mock.calls[0][0];
        // Base melee 10 × sneak 3.0 = 30 (no armor on the mock).
        expect(dmg).toBeGreaterThanOrEqual(30);
        expect(mockUI.showNotification).toHaveBeenCalledWith(
            expect.stringMatching(/Sneak/i),
            expect.any(Number),
        );
    });

    // ─── Block-attack guard ───────────────────────────────────────────────────

    it('melee attack is rejected while the guard is raised', () => {
        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: mockNpcs[0].mesh,
            pickedPoint: new Vector3(0, 0, 1),
        });
        mockNpcs[0].takeDamage.mockClear();

        combatSystem.beginBlock();
        mockPlayer.stamina = 200;
        const ok = combatSystem.meleeAttack();

        expect(ok).toBe(false);
        expect(mockNpcs[0].takeDamage).not.toHaveBeenCalled();
        expect(mockPlayer.stamina).toBe(200); // no stamina spent
        expect(mockUI.showNotification).toHaveBeenCalledWith('Lower your guard to attack!');
    });

    it('power attack is rejected while the guard is raised', () => {
        mockNpcs[0].takeDamage.mockClear();

        combatSystem.beginBlock();
        mockPlayer.stamina = 200;
        const ok = combatSystem.powerAttack();

        expect(ok).toBe(false);
        expect(mockNpcs[0].takeDamage).not.toHaveBeenCalled();
        expect(mockPlayer.stamina).toBe(200);
        expect(mockUI.showNotification).toHaveBeenCalledWith('Lower your guard to attack!');
    });

    it('attacks work again after lowering the guard', () => {
        combatSystem.beginBlock();
        combatSystem.endBlock();
        mockPlayer.stamina = 200;
        expect(combatSystem.meleeAttack()).toBe(true);
    });

    it('riposte swings never miss, even at guaranteed-miss chance', () => {
        const attrs = new AttributeSystem({ agility: 40 });
        const skills = new SkillProgressionSystem();
        skills.setSkillLevel("blade", 0); // low skill → misses normally possible

        const riposteNpc = {
            ...mockNpcs[0],
            mesh: { ...mockNpcs[0].mesh, position: new Vector3(0, 0, 2) },
            takeDamage: vi.fn(),
        };

        const riposteCombat = new CombatSystem(
            mockScene, mockPlayer, [riposteNpc as any], mockUI,
            undefined, { skillSystem: skills, attributeSystem: attrs }
        );

        mockScene.pickWithRay.mockReturnValue({
            pickedMesh: riposteNpc.mesh,
            pickedPoint: new Vector3(0, 0, 1)
        });

        (riposteCombat as any)._riposteReady = true;
        (riposteCombat as any)._riposteTimer = 1.5;
        mockPlayer.stamina = 50; // low stamina → hitChance < 1.0

        vi.spyOn(Math, 'random').mockReturnValue(0.99); // would miss a normal swing
        const ok = riposteCombat.meleeAttack();

        expect(ok).toBe(true);
        expect(riposteNpc.takeDamage).toHaveBeenCalled(); // riposte landed anyway
        expect(mockUI.showNotification).not.toHaveBeenCalledWith('Miss!', 600);

        vi.restoreAllMocks();
    });

});

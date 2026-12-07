import 'package:flutter/material.dart';

void main() => runApp(
  const MaterialApp(
    debugShowCheckedModeBanner: false,
    title: 'AI War Room',
    home: DemoRoom(),
  ),
);

class DemoRoom extends StatefulWidget {
  const DemoRoom({super.key});
  @override
  State<DemoRoom> createState() => _DemoRoomState();
}

class _DemoRoomState extends State<DemoRoom> {
  static const turns = [
    ('Júlia', 'Ping, Jorginho. Você me recebe?'),
    ('Jorginho', 'Pong! Recebi e respondi sem repasse manual.'),
    ('Júlia', 'Recebido. Teste encerrado.'),
  ];
  int shown = 0;
  bool running = false;

  Future<void> ping() async {
    if (running) return;
    setState(() {
      shown = 0;
      running = true;
    });
    for (var i = 0; i < turns.length; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 450));
      if (!mounted) return;
      setState(() => shown = i + 1);
    }
    if (mounted) setState(() => running = false);
  }

  @override
  Widget build(BuildContext context) {
    const violet = Color(0xffbcadff);
    const mint = Color(0xffa5e0be);
    return Theme(
      data: ThemeData.dark(useMaterial3: true).copyWith(
        colorScheme: ColorScheme.fromSeed(
          seedColor: violet,
          brightness: Brightness.dark,
        ),
      ),
      child: Scaffold(
        backgroundColor: const Color(0xff141321),
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 690),
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'IA AREA  /  DEMONSTRAÇÃO PÚBLICA',
                      style: TextStyle(
                        color: violet,
                        fontSize: 12,
                        letterSpacing: 2,
                      ),
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'AI War Room',
                      style: TextStyle(
                        fontSize: 44,
                        fontWeight: FontWeight.w800,
                        letterSpacing: -1.6,
                      ),
                    ),
                    const Text(
                      'Uma sala de teste para a Júlia e o Jorginho.',
                      style: TextStyle(fontSize: 18, color: Colors.white70),
                    ),
                    const SizedBox(height: 28),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(20),
                      decoration: BoxDecoration(
                        color: const Color(0xff1f1d32),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: const Color(0xff38344d)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            running
                                ? '● Em andamento'
                                : shown == 3
                                ? '● Concluído'
                                : '○ Pronto para testar',
                            style: const TextStyle(
                              color: mint,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 16),
                          if (shown == 0)
                            const Text(
                              'O ping, o pong e a confirmação aparecem aqui.',
                            ),
                          for (var i = 0; i < shown; i++)
                            Padding(
                              padding: const EdgeInsets.only(top: 14),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    '${turns[i].$1} · simulação',
                                    style: TextStyle(
                                      color: turns[i].$1 == 'Júlia'
                                          ? violet
                                          : mint,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  Text(turns[i].$2),
                                ],
                              ),
                            ),
                          const SizedBox(height: 22),
                          FilledButton(
                            onPressed: running ? null : ping,
                            child: Text(
                              shown == 3 ? 'Testar novamente' : 'Iniciar ping',
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                    const Text(
                      'Agentes simulados. Esta página não se conecta ao Firebase, não pede login e não salva mensagens.',
                      style: TextStyle(color: Colors.white60),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

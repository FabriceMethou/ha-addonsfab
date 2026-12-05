import 'dart:ui';

import 'package:flutter/material.dart';

import '../accounts/accounts_screen.dart';
import '../budgets/budgets_screen.dart';
import '../home/home_screen.dart';
import '../reports/reports_screen.dart';
import '../settings/settings_screen.dart';
import '../transactions/transactions_screen.dart';
import '../update/update_prompt.dart';

/// The six destinations, behind one bottom bar. Home first (1.3.0): the
/// answer to "how are we doing this month"; the old Overview opens from it.
/// Settings last (1.6.0), a tab of its own rather than behind a gear.
///
/// Built on an IndexedStack rather than swapping widgets, so each screen keeps
/// its scroll position and its loaded data while you move between them. On a
/// read-only app that is most of the value: switching tabs should feel like
/// looking away and back, not like reloading.
class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;

  @override
  void initState() {
    super.initState();
    // A newer version on the server is offered once a day, after the first
    // frame so the figures show first.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) offerUpdate(context, daily: true);
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      // The lists scroll under the see-through tab bar (glass on the chrome,
      // never under a figure: PLAN.md).
      extendBody: true,
      body: IndexedStack(
        index: _index,
        children: const [
          HomeScreen(),
          TransactionsScreen(),
          BudgetsScreen(),
          ReportsScreen(),
          AccountsScreen(),
          SettingsScreen(),
        ],
      ),
      bottomNavigationBar: ClipRect(
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: 20, sigmaY: 20),
          child: NavigationBar(
            selectedIndex: _index,
            onDestinationSelected: (i) => setState(() => _index = i),
            destinations: const [
              NavigationDestination(
                icon: Icon(Icons.home_outlined),
                selectedIcon: Icon(Icons.home),
                label: 'Home',
              ),
              NavigationDestination(
                icon: Icon(Icons.receipt_long_outlined),
                selectedIcon: Icon(Icons.receipt_long),
                label: 'Activity',
              ),
              NavigationDestination(
                icon: Icon(Icons.donut_small_outlined),
                selectedIcon: Icon(Icons.donut_small),
                label: 'Budgets',
              ),
              NavigationDestination(
                icon: Icon(Icons.bar_chart_outlined),
                selectedIcon: Icon(Icons.bar_chart),
                label: 'Reports',
              ),
              NavigationDestination(
                icon: Icon(Icons.account_balance_outlined),
                selectedIcon: Icon(Icons.account_balance),
                label: 'Accounts',
              ),
              NavigationDestination(
                icon: Icon(Icons.settings_outlined),
                selectedIcon: Icon(Icons.settings),
                label: 'Settings',
              ),
            ],
          ),
        ),
      ),
    );
  }
}
